function port(value: string): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 65535) {
    throw new Error(`PORT is not a valid port: ${value}`);
  }
  return number;
}

export function loadConfig(env: Record<string, string | undefined>) {
  return {
    port: port(env.PORT || '3000'),
    databaseFile: env.DATABASE_FILE || '/data/vacday-plan.sqlite',
    backupFolder: env.BACKUP_FOLDER || '/backups',
    /** Holds the sign-in, so it stays out of the backups. */
    cloudFile: env.CLOUD_FILE || '/data/google-drive.json',
    version: env.APP_VERSION || 'dev',
    /** Names under which browsers may open the app. */
    hosts: (env.VACDAY_HOSTS || 'localhost,127.0.0.1')
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean),
  };
}
