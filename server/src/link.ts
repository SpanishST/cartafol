import QRCode from 'qrcode';
import { t } from './i18n.ts';

export const dessiner = (lien: string) => QRCode.toString(lien, { type: 'svg', margin: 0 });

/** Lien de liaison Telegram, à toucher ou à scanner avec le téléphone. */
export const montrerLien = async (lien: string) => {
  console.log(`\n${t('Pour relier votre compte Telegram, scannez ce code ou ouvrez ce lien. Il sert une seule fois, pendant une heure.')}\n\n${await QRCode.toString(lien, { type: 'utf8' })}\n${lien}\n`);
};
