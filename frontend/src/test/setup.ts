import '@testing-library/jest-dom/vitest'
import { preloadMarkdown } from '../components/Markdown'

// The app starts loading the markdown chunk at boot. Tests start from that warmed state;
// markdown-loading.test.tsx covers the plain-text moment before it arrives.
await preloadMarkdown()
