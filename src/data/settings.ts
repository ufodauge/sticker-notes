import * as v from "valibot";
import { LocalDateSchema } from "../core/album.ts";
import { MATERIAL_KINDS } from "../core/material.ts";
import { SNS_KINDS } from "../core/sns.ts";
import { stickerDb } from "./db.ts";

const TutorialSchema = v.union([
  v.object({
    flow: v.picklist(["tutorial.start", "tutorial.received"]),
    at: v.pipe(v.number(), v.integer(), v.minValue(0)),
  }),
  v.object({ done: v.literal(true) }),
]);

export const SETTINGS = {
  // before there was one setting: the SNS of the last sticker made (read once, for the move)
  lastSns: v.object({ kind: v.picklist(SNS_KINDS), id: v.string() }),
  // the maker's SNS, put in each QR (an empty ID: none)
  sns: v.object({ kind: v.picklist(SNS_KINDS), id: v.string() }),
  sound: v.boolean(),
  backup: v.object({ receivedCount: v.pipe(v.number(), v.integer()), date: LocalDateSchema }),
  debug: v.object({ on: v.boolean(), unlockAll: v.boolean() }),
  materialsSeen: v.array(v.picklist(MATERIAL_KINDS)),
  // how far the first time through has got
  tutorial: TutorialSchema,
  // the room (the 3D desk) was found too slow here, even drawn lighter: the flat desk from then on
  flatDesk: v.boolean(),
  // the album lying open on the desk (its ID)
  album: v.string(),
};

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = v.InferOutput<(typeof SETTINGS)[K]>;

// The settings, kept in the database beside the stickers. One that is missing or no longer fits
// its schema reads as null.
export const settings = {
  get: async <K extends SettingKey>(key: K): Promise<SettingValue<K> | null> => {
    const raw = (await (await stickerDb()).get("settings", key))?.value;
    const r = v.safeParse(SETTINGS[key], raw);
    return r.success ? (r.output as SettingValue<K>) : null;
  },
  // resolves once the write is committed (not just requested), so a reload right after keeps it
  set: async <K extends SettingKey>(key: K, value: SettingValue<K>): Promise<void> => {
    const tx = (await stickerDb()).transaction("settings", "readwrite");
    await Promise.all([tx.store.put({ key, value }), tx.done]);
  },
};
