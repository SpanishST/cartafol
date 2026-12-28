const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

/**
 * A home server often uses plain HTTP, or HTTPS with a self-signed certificate.
 * Android refuses both by default: accept HTTP, and the certificates the user has installed on the phone.
 */
const XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="true">
    <trust-anchors><certificates src="system" /><certificates src="user" /></trust-anchors>
  </base-config>
</network-security-config>
`;
module.exports = (config) => withDangerousMod(withAndroidManifest(config, (c) => {
  AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$['android:networkSecurityConfig'] = '@xml/network';
  return c;
}), ['android', async (c) => {
  const d = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'network.xml'), XML);
  return c;
}]);
