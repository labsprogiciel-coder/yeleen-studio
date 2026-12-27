import { useEffect, useState } from 'react'

/** L'heure, remise à jour chaque seconde tant que `on` (un avancement affiché) ; immobile sinon. */
export default function useNow(on) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [on])
  return now
}
