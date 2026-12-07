import rulesData from '~/data/rules.json'
import notesData from '~/data/rule-notes.json'

export interface RuleDoc {
  id: string
  slug: string
  name: string
  category: string
  kind: 'check' | 'suggestion'
  weight: number
  framework: 'nuxt' | 'vue-spa' | 'all'
  description: string
}

export interface RuleNote {
  why?: string
  detects?: string
  bad?: string
  good?: string
}

export const allRules = rulesData as RuleDoc[]
export const ruleNotes = notesData as Record<string, RuleNote>

export const categories = [
  { key: 'foundation', label: 'Foundation', icon: 'i-lucide-layers', points: 20, blurb: 'App shell, error handling, config, favicon, 404 and metadata.' },
  { key: 'forms', label: 'Forms', icon: 'i-lucide-text-cursor-input', points: 15, blurb: 'Validation schemas, error surfacing, input types, labels and submit controls.' },
  { key: 'interaction', label: 'Interaction', icon: 'i-lucide-mouse-pointer-click', points: 10, blurb: 'Shortcuts, overlays, toasts, mobile navigation and confirmations.' },
  { key: 'states', label: 'States', icon: 'i-lucide-loader', points: 20, blurb: 'Loading, error, empty, pending and success states for async UI.' },
  { key: 'accessibility', label: 'Accessibility', icon: 'i-lucide-accessibility', points: 25, blurb: 'Labels, alt text, headings, focus, keyboard access and overlay titles.' },
  { key: 'production', label: 'Production', icon: 'i-lucide-rocket', points: 10, blurb: 'Console calls, hardcoded URLs, inline styles, semantic colors and images.' },
] as const

export const categoryLabel = (key: string) => categories.find(c => c.key === key)?.label ?? key

export const frameworkLabel = (f: RuleDoc['framework']) =>
  f === 'nuxt' ? 'Nuxt only' : f === 'vue-spa' ? 'Vue SPA only' : 'Nuxt & Vue'
