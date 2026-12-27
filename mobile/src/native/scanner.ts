import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { t } from '../logic/i18n.ts';
import DocumentScanner from 'react-native-document-scanner-plugin';

/**
 * Seul fichier qui connaît le scanner du téléphone : ML Kit sur Android, VisionKit sur iPhone.
 * Rend les images dans l'ordre, ou une liste vide si l'utilisateur annule.
 */
export const scannerPages = async (): Promise<{ pages: string[]; scanner: boolean }> => {
  try {
    const r = await DocumentScanner.scanDocument({ croppedImageQuality: 100 });
    return { pages: r.status === 'success' ? r.scannedImages ?? [] : [], scanner: true };
  } catch {
    // Pas de services Google, ou trop peu de mémoire : une photo simple.
    return { pages: await photographier(), scanner: false };
  }
};
const photographier = async (): Promise<string[]> => {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) throw new Error(t('Autorisez l’appareil photo dans les réglages du téléphone pour photographier vos documents.'));
  const r = await ImagePicker.launchCameraAsync({ quality: 0.9 });
  return r.canceled ? [] : r.assets.map((a) => a.uri);
};
/** Une qualité inférieure à 1 fait réenregistrer en JPEG : le serveur ne lit pas le HEIC. */
export const choisirPhotos = async (): Promise<string[]> => {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, orderedSelection: true, quality: 0.92 });
  return r.canceled ? [] : r.assets.map((a) => a.uri);
};
export const choisirPdf = async (): Promise<{ uri: string; nom: string }[]> => {
  const r = await File.pickFileAsync({ multipleFiles: true, mimeTypes: ['application/pdf'] });
  return r.canceled ? [] : r.result.map((f, i) => ({ uri: f.uri, nom: /\.pdf$/i.test(f.name) ? f.name : `document ${i + 1}.pdf` }));
};
