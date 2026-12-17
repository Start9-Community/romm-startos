import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '5.4.1:3',
  releaseNotes: {
    en_US:
      'Set Primary URL lists only addresses that other devices can open. If the URL you chose is not one of them, StartOS asks you to choose again.',
    es_ES:
      'Establecer URL principal solo muestra direcciones que otros dispositivos pueden abrir. Si la URL que elegiste no es una de ellas, StartOS te pide que elijas de nuevo.',
    de_DE:
      'Primäre URL festlegen listet nur Adressen auf, die andere Geräte öffnen können. Gehört die von Ihnen gewählte URL nicht dazu, fordert StartOS Sie auf, erneut zu wählen.',
    pl_PL:
      'Ustaw główny adres URL pokazuje tylko adresy, które inne urządzenia mogą otworzyć. Jeśli wybrany przez Ciebie adres URL do nich nie należy, StartOS poprosi o ponowny wybór.',
    fr_FR:
      "Définir l'URL principale ne propose que des adresses que d'autres appareils peuvent ouvrir. Si l'URL que vous avez choisie n'en fait pas partie, StartOS vous demande d'en choisir une autre.",
  },
  migrations: {
    up: async () => {},
    down: IMPOSSIBLE,
  },
})
