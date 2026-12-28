// First of all: data of older versions, which the other modules read under its new name.
import './native/french-storage.ts';
// The language first: the other modules build texts as soon as they load.
import './native/language.ts';
// The background task must be declared before the interface: Android can start the app without a screen, just for it.
import './native/uploads.ts';
import 'expo-router/entry';
