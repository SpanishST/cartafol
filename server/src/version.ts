import project from '../../package.json' with { type: 'json' };

/** One number for the server, the web interface and the Android app: `npm version` changes it everywhere. */
export const VERSION: string = project.version;
