// La langue d'abord : les autres modules écrivent déjà des textes.
import './native/language.ts';
// La tâche de fond doit être déclarée avant l'interface : Android peut lancer l'app sans écran, juste pour elle.
import './native/uploads.ts';
import 'expo-router/entry';
