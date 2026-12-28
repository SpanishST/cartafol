import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { t } from '../logic/i18n.ts';
import DocumentScanner from 'react-native-document-scanner-plugin';

/**
 * The only file that knows the phone's scanner: ML Kit on Android, VisionKit on iPhone.
 * Returns the images in order, or an empty list if the user cancels.
 */
export const scannerPages = async (): Promise<{ pages: string[]; scanner: boolean }> => {
  try {
    const r = await DocumentScanner.scanDocument({ croppedImageQuality: 100 });
    return { pages: r.status === 'success' ? r.scannedImages ?? [] : [], scanner: true };
  } catch {
    // No Google services, or too little memory: a plain photo.
    return { pages: await takePhoto(), scanner: false };
  }
};
const takePhoto = async (): Promise<string[]> => {
  const { granted } = await ImagePicker.requestCameraPermissionsAsync();
  if (!granted) throw new Error(t('Allow the camera in the phone settings to photograph your documents.'));
  const r = await ImagePicker.launchCameraAsync({ quality: 0.9 });
  return r.canceled ? [] : r.assets.map((a) => a.uri);
};
/** A quality below 1 forces a new save as JPEG: the server does not read HEIC. */
export const choosePhotos = async (): Promise<string[]> => {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, orderedSelection: true, quality: 0.92 });
  return r.canceled ? [] : r.assets.map((a) => a.uri);
};
export const choosePdf = async (): Promise<{ uri: string; name: string }[]> => {
  const r = await File.pickFileAsync({ multipleFiles: true, mimeTypes: ['application/pdf'] });
  return r.canceled ? [] : r.result.map((f, i) => ({ uri: f.uri, name: /\.pdf$/i.test(f.name) ? f.name : `document ${i + 1}.pdf` }));
};
