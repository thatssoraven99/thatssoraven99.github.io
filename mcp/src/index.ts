#!/usr/bin/env node
// The MCP server: it describes 4 tools to an AI assistant and runs them when asked.
// It talks over "stdio" (standard input/output), which is how Claude Desktop and
// most AI apps launch local tools. Because stdout is the conversation channel,
// never use console.log here — use console.error for debug messages.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  CATEGORIES,
  SEASONS,
  STYLES,
  addItem,
  filterItems,
  loadCloset,
  searchItems,
  suggestOutfit,
  type ClosetItem,
} from "./closet.js";

const server = new McpServer({ name: "closet", version: "0.1.0" });

// Every tool answers with JSON text the assistant can read.
const reply = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

// A short version of an item for lists, so answers stay small.
const summary = (i: ClosetItem) => ({
  id: i.id,
  name: i.name,
  category: i.category,
  color: i.color,
  location: i.location,
});

// ---------- Tool 1: list_items ----------
server.registerTool(
  "list_items",
  {
    title: "List closet items",
    description:
      "List the clothes in Raven's closet. Every filter is optional; with no filters it lists everything. " +
      "Use this to browse (for example: all black tops, or everything for winter). " +
      "Each result includes where the item lives (closet, rack, shelf, or bin).",
    inputSchema: {
      category: z.enum(CATEGORIES).optional().describe("Only this kind of item: top, bottom, dress, outerwear, shoes, or accessory."),
      color: z.string().optional().describe('Only items whose color contains this word, e.g. "black" or "red".'),
      season: z.enum(SEASONS).optional().describe("Only items comfortable in this season."),
      location: z.string().optional().describe('Only items stored somewhere matching this, e.g. "Walk-in" or "Bin 4".'),
    },
    annotations: { readOnlyHint: true },
  },
  async (filters) => {
    const items = filterItems(await loadCloset(), filters);
    return reply({ count: items.length, items: items.map(summary) });
  },
);

// ---------- Tool 2: search_items ----------
server.registerTool(
  "search_items",
  {
    title: "Search closet",
    description:
      'Find closet items by keyword, matching name, color, material, pattern, tags, notes, and location. ' +
      'Every word must match, so "black satin" only returns pieces that are both. ' +
      'Examples: "satin", "plaid", "thigh-high", "leather jacket".',
    inputSchema: {
      query: z.string().min(1).describe("One or more keywords to look for."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ query }) => {
    const items = searchItems(await loadCloset(), query);
    return reply({ query, count: items.length, items });
  },
);

// ---------- Tool 3: suggest_outfit ----------
server.registerTool(
  "suggest_outfit",
  {
    title: "Suggest an outfit",
    description:
      "Build one outfit using ONLY items Raven owns, based on the occasion and temperature. " +
      "Returns the pieces, a grab list saying where each piece lives, anything missing from the closet, and why it chose them. " +
      "To 'swipe' on a piece Raven doesn't want, call again with that piece's id in exclude_ids. " +
      "Never suggest clothes that aren't in the result.",
    inputSchema: {
      occasion: z.string().min(1).describe('What the outfit is for, e.g. "cocktail mixer", "work", "tech event", "errands".'),
      temperature_f: z.number().min(-40).max(130).optional().describe("Today's temperature in °F, e.g. 40."),
      exclude_ids: z.array(z.string()).optional().describe("Item ids to leave out (pieces Raven passed on)."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ occasion, temperature_f, exclude_ids }) => {
    const result = suggestOutfit(await loadCloset(), {
      occasion,
      temperatureF: temperature_f,
      excludeIds: exclude_ids,
    });
    return reply(result);
  },
);

// ---------- Tool 4: add_item ----------
server.registerTool(
  "add_item",
  {
    title: "Add to closet",
    description:
      "Add a new clothing item to Raven's closet. Name, category, color, and location are required. " +
      "If no location was given, ask Raven which closet, rack, shelf, or bin it lives in before calling. " +
      "Returns the saved item with its new id.",
    inputSchema: {
      name: z.string().min(1).describe('Short name, e.g. "Black satin slip skirt".'),
      category: z.enum(CATEGORIES).describe("What kind of item it is."),
      color: z.string().min(1).describe('Main color, e.g. "black" or "cream".'),
      location: z.string().min(1).describe('Where it lives, e.g. "Walk-in, Rack 2" or "Coat closet".'),
      material: z.string().optional().describe('e.g. "satin", "denim", "leather", "knit".'),
      pattern: z.string().optional().describe('e.g. "plaid", "striped", "solid".'),
      seasons: z.array(z.enum(SEASONS)).optional().describe("Seasons it's comfortable in. Leave out for all seasons."),
      styles: z.array(z.enum(STYLES)).optional().describe("Events it works for. Leave out for casual."),
      tags: z.array(z.string()).optional().describe('Extra search words, e.g. ["thigh-high", "stretchy"].'),
      photo: z.string().optional().describe("Optional link to a photo of the item."),
      notes: z.string().optional().describe("Anything else worth remembering."),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  },
  async (input) => {
    const item = await addItem(input);
    return reply({ saved: true, item });
  },
);

// ---------- Start ----------
await server.connect(new StdioServerTransport());
console.error("Closet MCP server is running (stdio).");
