/**
 * Le stockage d'un Durable Object, en mémoire, pour les tests : `get`, `put` (une clé, ou plusieurs d'un coup comme le vrai : un objet
 * { clé: valeur }), `delete` (une clé ou une liste) et, avec `alarms`, l'alarme (`getAlarm`, `setAlarm` : rien ne la déclenche, le test
 * appelle `account.alarm()`). `store` : la Map des valeurs ; `alarm()` : l'heure du réveil prévu, ou null ; `clearAlarm()` l'oublie
 * (comme le runtime quand il lance le réveil).
 */
export function memoryStorage({ alarms = false, store = new Map() } = {}) {
  let alarm = null
  const storage = {
    get: async (k) => structuredClone(store.get(k)),
    put: async (k, v) => {
      if (typeof k === 'string') store.set(k, structuredClone(v))
      else for (const [key, value] of Object.entries(k)) store.set(key, structuredClone(value))
    },
    delete: async (k) => { for (const key of [].concat(k)) store.delete(key) },
    ...(alarms ? { getAlarm: async () => alarm, setAlarm: async (at) => { alarm = at } } : {}),
  }
  return { storage, store, alarm: () => alarm, clearAlarm: () => { alarm = null } }
}
