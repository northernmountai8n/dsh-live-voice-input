/**
 * Live voice input — Host half.
 *
 * All transcription and microphone work belongs to the browser plugin. This
 * entry only gives the bundle a Host row so the profile can load its client.
 * The actual recognizers are the official Voice input plugin's
 * `deepseek-asr` and `sensevoice-local` providers, reached through the public
 * speech Remote.
 */
export function apply() {}
