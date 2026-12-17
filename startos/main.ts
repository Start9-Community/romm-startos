import { T } from '@start9labs/start-sdk'
import { sdk } from './sdk'
import { i18n } from './i18n'
import { storeJson } from './fileModels/store.json'
import { primaryUrl } from './primaryUrl'
import { storageMigrationDaemons } from './storageMigration'
import {
  checkLibraryStorage,
  libraryMounts,
  selectedLibraryMount,
} from './storage'
import { copyIdentity, storageState } from './storageState'
import {
  adminEmail,
  adminUsername,
  databaseHost,
  databaseName,
  databasePort,
  databaseUser,
  uiPort,
} from './utils'

// RomM starts only after root no longer accepts the application password.
const grantSql = `
  CREATE USER IF NOT EXISTS '${databaseUser}'@'%' IDENTIFIED BY '$APP_PASSWORD';
  ALTER USER '${databaseUser}'@'%' IDENTIFIED BY '$APP_PASSWORD';
  GRANT ALL PRIVILEGES ON ${databaseName}.* TO '${databaseUser}'@'%';
  CREATE USER IF NOT EXISTS '${databaseUser}'@'${databaseHost}' IDENTIFIED BY '$APP_PASSWORD';
  ALTER USER '${databaseUser}'@'${databaseHost}' IDENTIFIED BY '$APP_PASSWORD';
  GRANT ALL PRIVILEGES ON ${databaseName}.* TO '${databaseUser}'@'${databaseHost}';
  ALTER USER IF EXISTS 'root'@'%' IDENTIFIED BY '$ROOT_PASSWORD';
  ALTER USER 'root'@'localhost' IDENTIFIED BY '$ROOT_PASSWORD';
  SELECT GROUP_CONCAT(QUOTE(User), '@', QUOTE(Host)) INTO @anonymous FROM mysql.user WHERE User = '';
  EXECUTE IMMEDIATE IFNULL(CONCAT('DROP USER ', @anonymous), 'DO 0');
`

const grantScript = `
set -eu
for pw in "$ROOT_PASSWORD" "$APP_PASSWORD"; do
  MYSQL_PWD="$pw" mariadb --protocol=socket -u root -e "${grantSql}" && exit 0
done
echo "could not prepare MariaDB accounts" >&2
exit 1
`

// RomM only accepts an account through its API, so the very first one is
// created against the started server rather than seeded on disk.
const createAdminScript = `
set -eu
API=http://127.0.0.1:${uiPort}/api
i=0
until curl -sf -c /tmp/rj -o /tmp/hb "$API/heartbeat"; do
  i=$((i + 1)); [ "$i" -ge 60 ] && { echo "RomM never answered on $API/heartbeat" >&2; exit 1; }
  sleep 2
done
if ! grep -q '"SHOW_SETUP_WIZARD":true' /tmp/hb; then
  echo "RomM already has an account"
  exit 0
fi
CSRF=$(awk '/romm_csrftoken/ { print $7 }' /tmp/rj)
[ -n "$CSRF" ] || { echo "no CSRF cookie in RomM's heartbeat response" >&2; exit 1; }
cat > /tmp/user.json <<JSON
{"username":"$ADMIN_USERNAME","email":"$ADMIN_EMAIL","password":"$ADMIN_PASSWORD","role":"admin"}
JSON
STATUS=$(curl -s -b /tmp/rj -o /tmp/body -w '%{http_code}' -X POST "$API/users" \
  -H "x-csrftoken: $CSRF" \
  -H 'Content-Type: application/json' \
  -d @/tmp/user.json)
rm -f /tmp/user.json
if [ "$STATUS" != "201" ]; then
  echo "RomM refused the admin account (HTTP $STATUS): $(head -c 400 /tmp/body)" >&2
  exit 1
fi
echo "created the RomM admin account"
`

export const main = sdk.setupMain(async ({ effects }) => {
  const pending = await storeJson.read(copyIdentity).const(effects)
  if (pending) {
    const { job } = storageState(await storeJson.read().once())
    return storageMigrationDaemons(effects, job!)
  }
  const store = await storeJson.read().const(effects)
  const { active } = storageState(store)
  const baseUrl = await primaryUrl.bestUsable(effects).const()
  if (
    !store?.databaseRootPassword ||
    !store.databasePassword ||
    !store.authSecret
  ) {
    throw new Error('RomM internal secrets have not been initialized')
  }
  if (!store.adminPassword) {
    throw new Error('The RomM admin password has not been set')
  }

  await checkLibraryStorage(effects, active)

  let smtp: T.SmtpValue | null = null
  if (store.smtp?.selection === 'system') {
    const systemSmtp = await sdk.getSystemSmtp(effects).const()
    if (systemSmtp) {
      smtp = {
        ...systemSmtp,
        from: store.smtp.value.customFrom || systemSmtp.from,
      }
    }
  } else if (store.smtp?.selection === 'custom') {
    const { host, from, username, password, security } =
      store.smtp.value.provider.value
    smtp = {
      host,
      from,
      username,
      password,
      port: Number(security.value.port),
      security: security.selection,
    }
  }

  const mariadb = sdk.SubContainer.of(
    effects,
    { imageId: 'mariadb' },
    sdk.Mounts.of().mountVolume({
      volume: sdk.volumes.database,
      subpath: null,
      mountpoint: '/var/lib/mysql',
      readonly: false,
    }),
    'romm-mariadb-sub',
  )

  const romm = sdk.SubContainer.of(
    effects,
    { imageId: 'romm' },
    libraryMounts(),
    'romm-app-sub',
  )

  if (active) await romm.mount(selectedLibraryMount(active))

  return sdk.Daemons.of(effects)
    .addDaemon('mariadb', {
      subcontainer: mariadb,
      exec: {
        command: sdk.useEntrypoint([
          'mariadbd',
          `--bind-address=${databaseHost}`,
        ]),
        runAsInit: true,
        env: {
          MARIADB_ROOT_PASSWORD: store.databaseRootPassword,
          MARIADB_DATABASE: databaseName,
          MARIADB_USER: databaseUser,
          MARIADB_PASSWORD: store.databasePassword,
        },
      },
      ready: {
        display: i18n('Database'),
        gracePeriod: 120000,
        fn: () =>
          sdk.healthCheck.checkPortListening(effects, databasePort, {
            successMessage: i18n('MariaDB is ready'),
            errorMessage: i18n('MariaDB is not ready'),
          }),
      },
      requires: [],
    })
    .addOneshot('database-grants', {
      subcontainer: mariadb,
      exec: {
        command: ['sh', '-c', grantScript],
        user: 'root',
        env: {
          ROOT_PASSWORD: store.databaseRootPassword,
          APP_PASSWORD: store.databasePassword,
        },
      },
      requires: ['mariadb'],
    })
    .addDaemon('romm', {
      subcontainer: romm,
      exec: {
        command: sdk.useEntrypoint(),
        runAsInit: true,
        env: {
          DB_HOST: databaseHost,
          DB_PORT: String(databasePort),
          DB_NAME: databaseName,
          DB_USER: databaseUser,
          DB_PASSWD: store.databasePassword,
          ROMM_AUTH_SECRET_KEY: store.authSecret,
          ...(store.igdb?.selection === 'enabled' && {
            IGDB_CLIENT_ID: store.igdb.value.clientId,
            IGDB_CLIENT_SECRET: store.igdb.value.clientSecret,
          }),
          ...(store.mobygames?.selection === 'enabled' && {
            MOBYGAMES_API_KEY: store.mobygames.value.apiKey,
          }),
          ...(store.steamgriddb?.selection === 'enabled' && {
            STEAMGRIDDB_API_KEY: store.steamgriddb.value.apiKey,
          }),
          ...(smtp && {
            SMTP_HOST: smtp.host,
            SMTP_PORT: String(smtp.port),
            SMTP_SECURITY: smtp.security,
            SMTP_FROM: smtp.from,
            ...(smtp.username && { SMTP_USERNAME: smtp.username }),
            ...(smtp.password && { SMTP_PASSWORD: smtp.password }),
          }),
          ...(baseUrl && { ROMM_BASE_URL: baseUrl }),
        },
      },
      ready: {
        display: i18n('Web Interface'),
        gracePeriod: 180000,
        fn: async () => {
          const listening = await sdk.healthCheck.checkPortListening(
            effects,
            uiPort,
            {
              successMessage: i18n('RomM is ready'),
              errorMessage: i18n('RomM is not ready'),
            },
          )
          if (listening.result === 'success') return listening
          // RomM's entrypoint runs its schema migrations before it opens the port.
          const { exitCode } = await romm.exec([
            'pgrep',
            '-f',
            'alembic upgrade',
          ])
          return exitCode === 0
            ? {
                result: 'starting',
                message: i18n(
                  'Applying database migrations. After an update this can take 15–20 minutes on a large library; do not stop or restart RomM.',
                ),
              }
            : listening
        },
      },
      requires: ['database-grants'],
    })
    .addOneshot('admin-account', {
      subcontainer: romm,
      exec: {
        command: ['sh', '-c', createAdminScript],
        env: {
          ADMIN_USERNAME: adminUsername,
          ADMIN_EMAIL: adminEmail,
          ADMIN_PASSWORD: store.adminPassword,
        },
      },
      requires: ['romm'],
    })
})
