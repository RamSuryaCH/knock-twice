import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { QUICK_PHRASES } from '@knock-twice/morse-core';
import type { SettingsPatch } from '@knock-twice/protocol';

/**
 * Local preferences, validated with zod on every load so a corrupted or
 * hand-edited localStorage entry can never crash the app: invalid fields fall
 * back to defaults one by one.
 */

export const SPEECH_LANGS = ['en-IN', 'en-US', 'hi-IN'] as const;
export const PULSE_WEIGHTS = ['light', 'standard', 'strong'] as const;
export const THEMES = ['seance', 'contrast'] as const;
export const MOTION_PREFS = ['system', 'reduce', 'full'] as const;

export const AppSettingsSchema = z.object({
  wpm: z.number().int().min(5).max(40).catch(12),
  farnsworth: z.boolean().catch(true),
  farnsworthWpm: z.number().int().min(3).max(40).catch(8),
  haptics: z.boolean().catch(true),
  audio: z.boolean().catch(true),
  flash: z.boolean().catch(false),
  flashAcknowledged: z.boolean().catch(false),
  toneHz: z.number().int().min(500).max(800).catch(640),
  volume: z.number().min(0).max(1).catch(0.35),
  pulseWeight: z.enum(PULSE_WEIGHTS).catch('standard'),
  compression: z.enum(['off', 'standard', 'telegraphese']).catch('standard'),
  qCodes: z.boolean().catch(false),
  speakReplies: z.boolean().catch(true),
  speechLang: z.enum(SPEECH_LANGS).catch('en-IN'),
  theme: z.enum(THEMES).catch('seance'),
  motion: z.enum(MOTION_PREFS).catch('system'),
  largeText: z.boolean().catch(false),
  quickPhrases: z.array(z.string().trim().min(1).max(80)).max(12).catch([]),
});

export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const DEFAULT_QUICK_PHRASES: readonly string[] = [
  'Are you okay?',
  'Do you need water?',
  'Dinner is ready',
  'I am here',
  'The doctor is coming',
  'Time for your medicine',
];

export const DEFAULT_APP_SETTINGS: AppSettings = Object.freeze({
  ...AppSettingsSchema.parse({}),
  quickPhrases: [...DEFAULT_QUICK_PHRASES],
}) as AppSettings;

const STORAGE_KEY = 'knock-twice.settings.v1';

export function parseSettings(raw: unknown): AppSettings {
  const base = typeof raw === 'object' && raw !== null ? raw : {};
  const parsed = AppSettingsSchema.parse(base);
  const hasPhrases = Array.isArray((base as { quickPhrases?: unknown }).quickPhrases);
  return { ...parsed, quickPhrases: hasPhrases ? parsed.quickPhrases : [...DEFAULT_QUICK_PHRASES] };
}

function load(): AppSettings {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_APP_SETTINGS;
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? DEFAULT_APP_SETTINGS : parseSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

let current: AppSettings = load();
const listeners = new Set<() => void>();

export function getSettings(): AppSettings {
  return current;
}

export function updateSettings(patch: Partial<AppSettings>): void {
  current = parseSettings({ ...current, ...patch });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Private mode or quota: keep the in-memory value.
  }
  for (const l of listeners) l();
}

export function resetSettings(): void {
  updateSettings({ ...DEFAULT_APP_SETTINGS, quickPhrases: [...DEFAULT_QUICK_PHRASES] });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSettings(): AppSettings {
  return useSyncExternalStore(subscribe, getSettings, () => DEFAULT_APP_SETTINGS);
}

/** Timing options for morse-core from the user's settings. */
export function timingFor(settings: Pick<AppSettings, 'wpm' | 'farnsworth' | 'farnsworthWpm'>): {
  wpm: number;
  farnsworthWpm?: number;
} {
  return settings.farnsworth && settings.farnsworthWpm < settings.wpm
    ? { wpm: settings.wpm, farnsworthWpm: settings.farnsworthWpm }
    : { wpm: settings.wpm };
}

/** The subset shared with the paired device (protocol settings.sync). */
export function protocolSettings(s: AppSettings): SettingsPatch {
  const patch: SettingsPatch = {
    wpm: s.wpm,
    haptics: s.haptics,
    audio: s.audio,
    flash: s.flash,
    compression: s.compression,
    qCodes: s.qCodes,
  };
  if (s.farnsworth && s.farnsworthWpm < s.wpm) patch.farnsworthWpm = s.farnsworthWpm;
  return patch;
}

/** Suggestions for the quick-phrase editor. */
export const PHRASE_SUGGESTIONS: readonly string[] = QUICK_PHRASES.slice(0, 12);
