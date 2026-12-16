import { Compass, Gem, Layers, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { coneArt, pathArt, relicArt, skillArt } from './art-data'
import './collection-art.css'

const symbols = { path: Compass, cone: Layers, relic: Gem, skill: Sparkles }
type ArtProps = { id: string; size?: number }

function Icon({ kind, src, size = 48 }: { kind: keyof typeof symbols; src?: string; size?: number }) {
  const [failed, setFailed] = useState<string>()
  const Symbol = symbols[kind]
  return (
    <span
      className={`collection-art collection-art-${kind}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {src && failed !== src ? (
        <img
          src={src}
          width={size}
          height={size}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(src)}
        />
      ) : (
        <Symbol size={Math.round(size * 0.6)} />
      )}
    </span>
  )
}

export function PathArt({ id, size = 20 }: ArtProps) {
  return <Icon kind="path" src={pathArt(id)} size={size} />
}

export function ConeArt({ id, size }: ArtProps) {
  return <Icon kind="cone" src={coneArt(id)} size={size} />
}

export function RelicArt({ id, slot, size }: ArtProps & { slot?: string }) {
  return <Icon kind="relic" src={relicArt(id, slot)} size={size} />
}

export function SkillArt({ id, skill, size }: ArtProps & { skill: string }) {
  return <Icon kind="skill" src={skillArt(id, skill)} size={size} />
}
