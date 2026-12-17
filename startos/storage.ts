import { type T } from '@start9labs/start-sdk'
import { sdk } from './sdk'
import { mainMountpoint, redisMountpoint } from './utils'
import { checkStorage } from './storageCopy'
import type { LibraryStorage } from './storageState'
export { storageShape, storageMigrationShape } from './storageState'
export type { LibraryStorage, StorageMigration } from './storageState'

// A provider's id and `data` volume must match this, and its range in dependencies.ts.
type StorageProviderManifest = Omit<T.SDKManifest, 'id' | 'volumes'> & {
  id: 'nextexplorer' | 'filebrowser'
  volumes: ['data']
}

export function mountStorage(
  mounts: ReturnType<typeof sdk.Mounts.of>,
  storage: LibraryStorage | undefined,
  mountpoint: string,
  readonly: boolean,
  remap = false,
  libraryOnly = false,
) {
  if (!storage || storage.location === 'internal') {
    return mounts.mountVolume({
      volume: sdk.volumes.main,
      subpath: storage
        ? `storage/${storage.subpath}${libraryOnly ? '/library' : ''}`
        : libraryOnly
          ? 'library'
          : null,
      mountpoint,
      readonly,
    })
  }

  return mounts.mountDependency<StorageProviderManifest>({
    dependencyId: storage.location,
    volumeId: 'data',
    subpath: `${storage.subpath}${libraryOnly ? '/library' : ''}`,
    mountpoint,
    readonly,
    ...(remap && {
      idmap: [{ fromId: 1000, toId: 0 }],
    }),
  })
}

export function libraryMounts() {
  return sdk.Mounts.of()
    .mountVolume({
      volume: sdk.volumes.main,
      subpath: null,
      mountpoint: mainMountpoint,
      readonly: false,
    })
    .mountVolume({
      volume: sdk.volumes.main,
      subpath: 'redis-data',
      mountpoint: redisMountpoint,
      readonly: false,
    })
}

export function selectedLibraryMount(storage: LibraryStorage) {
  return mountStorage(
    sdk.Mounts.of(),
    storage,
    `${mainMountpoint}/library`,
    false,
    true,
    true,
  )
}

export async function checkLibraryStorage(
  effects: T.Effects,
  storage: LibraryStorage | undefined,
) {
  if (!storage) return
  await sdk.SubContainer.withTemp(
    effects,
    { imageId: 'romm' },
    mountStorage(sdk.Mounts.of(), storage, '/storage-source', true),
    'romm-check-storage',
    async (sub) => checkStorage(await sub.subpath('/storage-source')),
  )
}
