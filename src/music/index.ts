/** Public API of the Melora music engine. UI code imports from here only. */
export * from './types';
export { compose, type ComposeRequest } from './composition';
export { interpretText, suggestMood, type Interpretation } from './interpret';
export { MOODS, MOOD_LIST, type MoodProfile } from './moods';
export { compositionToMidi, exportMidiBytes, downloadMidi } from './midi-export';
export { midiToName, keyName } from './scales';
