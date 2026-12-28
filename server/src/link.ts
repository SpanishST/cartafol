import QRCode from 'qrcode';
import { t } from './i18n.ts';

export const draw = (link: string) => QRCode.toString(link, { type: 'svg', margin: 0 });

/** Link to connect a Telegram account, to tap or to scan with the phone. */
export const showLink = async (link: string) => {
  console.log(`\n${t('To link your Telegram account, scan this code or open this link. It works once, for one hour.')}\n\n${await QRCode.toString(link, { type: 'utf8' })}\n${link}\n`);
};
