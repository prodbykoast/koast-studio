// Drum kits shown on /sounds (from the original koast.studio sounds page).
// cover: local path under /public/assets/kits/. href: the kit's product/download page.
// Leave a field empty and the page renders without it (no broken image, no dead button).
export type Kit = { title: string; tag: string; cover: string; href: string; description: string[] }

export const KITS: Kit[] = [
  { title: 'SHIPWRECK (Drum Kit)', tag: 'FREE', cover: '', href: '', description: [] },
  { title: 'WAVEWORLD [Multi-kit]', tag: '', cover: '', href: '', description: [] },
]
