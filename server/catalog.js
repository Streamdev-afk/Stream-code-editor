// Multi-provider model catalog. Each entry names a model by a pattern (not an exact id), the server looks the real id up
// from the provider's own /models list, so new versions keep working. Add the key in Render and the model appears.
// Tiers: free (OpenRouter/Groq, handled elsewhere) · go · plus · pro · max   (min ION plan that unlocks it)
export const PROVIDERS = {
  fireworks: { name: 'Fireworks', env: 'FIREWORKS_API_KEY', base: 'https://api.fireworks.ai/inference/v1' },
  cerebras: { name: 'Cerebras', env: 'CEREBRAS_API_KEY', base: 'https://api.cerebras.ai/v1' },
  together: { name: 'Together', env: 'TOGETHER_API_KEY', base: 'https://api.together.xyz/v1' },
  gemini: { name: 'Google AI Studio', env: 'GEMINI_API_KEY', base: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  mistral: { name: 'Mistral', env: 'MISTRAL_API_KEY', base: 'https://api.mistral.ai/v1' },
  sambanova: { name: 'SambaNova', env: 'SAMBANOVA_API_KEY', base: 'https://api.sambanova.ai/v1' },
  xkiro: { name: 'xKiro', env: 'XKIRO_API_KEY', base: 'https://api.xkiro.com/v1' },
  cloudflare: { name: 'Cloudflare Workers AI', env: 'CLOUDFLARE_API_KEY', get base() { return `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID || 'missing'}/ai/v1` } },
}

// providers: tried in order (first one with a key, falls through to the next if it fails)
export const CATALOG = [
  { key: 'kimi', providers: ['fireworks', 'together'], match: /kimi-k3(?!.*(flash|fast))/i, label: 'Kimi K3', tier: 'pro', cost: 5, speed: 2, power: 5, badge: 'max',
    best: 'Hardest coding, big refactors, long agent jobs', weak: 'Slower and uses the most credits' },
  { key: 'glm', providers: ['fireworks', 'together'], match: /glm-5p3$|glm-5\.3$/i, label: 'GLM 5.3', tier: 'plus', cost: 3, speed: 3, power: 4, badge: 'pro',
    best: 'Strong all-round coder, full projects, debugging', weak: 'Not the fastest' },
  { key: 'deepseek', providers: ['fireworks', 'together'], match: /deepseek-v4p?1?.*flash(?!-\d)/i, label: 'DeepSeek V4.1 Flash', tier: 'go', cost: 1, speed: 4, power: 3, badge: 'alt',
    best: 'Cheap and quick coding, edits, explanations', weak: 'Can miss details on very large tasks' },
  { key: 'minimax', providers: ['fireworks', 'together'], match: /minimax-m3.*flash/i, label: 'MiniMax M3.1 Flash', tier: 'go', cost: 1, speed: 4, power: 3, badge: 'alt',
    best: 'Agent tasks and tool use at low cost', weak: 'Simpler reasoning than GLM or Kimi' },
  { key: 'glmflash', providers: ['fireworks', 'together'], match: /glm-5p3-flash|glm-5\.3-flash/i, label: 'GLM 5.3 Flash', tier: 'go', cost: 1, speed: 5, power: 2, badge: 'fast',
    best: 'Quick questions and small fixes', weak: 'Simple tasks only' },
  { key: 'gptoss120', providers: ['cerebras'], match: /gpt-oss-120b/i, label: 'GPT-OSS 120B (Cerebras)', tier: 'go', cost: 1, speed: 5, power: 3, badge: 'fast',
    best: 'Lightning-fast replies, quick edits, autocomplete-style work', weak: 'Smaller context, fewer models' },
  // free-tier providers: strong models, so they are paid-only to pick by hand. Auto also rotates through them.
  { key: 'gemini', providers: ['gemini'], match: /^gemini-.*flash(?!.*(lite|image|tts|live|audio|thinking))/i, label: 'Gemini Flash', tier: 'go', cost: 1, speed: 4, power: 4, badge: 'pro', auto: true,
    best: 'Big context, quick and capable coding', weak: 'Free quota is shared, can rate limit' },
  { key: 'mistrallarge', providers: ['mistral'], match: /^mistral-large-latest$/i, label: 'Mistral Large', tier: 'go', cost: 2, speed: 3, power: 4, badge: 'pro', auto: true,
    best: 'Solid all-round coding and writing', weak: 'Not the fastest' },
  { key: 'samballama', providers: ['sambanova'], match: /llama-3\.3-70b/i, label: 'Llama 3.3 70B (SambaNova)', tier: 'go', cost: 1, speed: 5, power: 3, badge: 'fast', auto: true,
    best: 'Very fast replies on a strong open model', weak: 'Older model, simpler reasoning' },
  { key: 'cfllama', providers: ['cloudflare'], fixed: { cloudflare: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' }, match: /llama-3\.3-70b/i, label: 'Llama 3.3 70B (Cloudflare)', tier: 'go', cost: 1, speed: 4, power: 3, badge: 'alt', auto: true,
    best: 'Quick general coding', weak: 'Daily free quota is small' },
  { key: 'cbqwen', providers: ['cerebras'], match: /qwen/i, label: 'Qwen (Cerebras)', tier: 'go', cost: 1, speed: 5, power: 3, badge: 'fast',
    best: 'Very fast general coding', weak: 'Smaller than Kimi or GLM' },
]

// xKiro gateway (OpenAI-compatible). 38 models: light and mid ones are free for everyone, the strong ones need a paid plan.
// Add XKIRO_API_KEY in Render. Ids are fixed, so no model-list lookup is needed.
CATALOG.push(
  { key: 'xkqwen38omniflash', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.8-omni-flash:free' }, match: /^$/, label: 'Qwen3.8 Omni Flash (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Quick chat, images and everyday questions', weak: 'Simple tasks only' },
  { key: 'xkqwen38max', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.8-max:free' }, match: /^$/, label: 'Qwen3.8 Max (xKiro)', tier: 'plus', cost: 3, speed: 1, power: 5, badge: 'max',
    best: 'Hardest coding and long projects', weak: 'Slowest, uses the most credits' },
  { key: 'xkqwen38maxpreview', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.8-max-preview:free' }, match: /^$/, label: 'Qwen3.8 Max Preview (xKiro)', tier: 'plus', cost: 3, speed: 1, power: 5, badge: 'max',
    best: 'Newest Qwen max, hard coding and refactors', weak: 'Slowest, uses the most credits' },
  { key: 'xkqwen37max', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.7-max:free' }, match: /^$/, label: 'Qwen3.7 Max (xKiro)', tier: 'plus', cost: 3, speed: 1, power: 5, badge: 'max',
    best: 'Strong all-round coding and reasoning', weak: 'Slowest, uses the most credits' },
  { key: 'xkqwen37plus', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.7-plus:free' }, match: /^$/, label: 'Qwen3.7 Plus (xKiro)', tier: 'go', cost: 2, speed: 2, power: 4, badge: 'pro',
    best: 'Capable coding and full features', weak: 'Slower, uses more credits' },
  { key: 'xkqwen37flash', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.7-flash:free' }, match: /^$/, label: 'Qwen3.7 Flash (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Fast small edits and explanations', weak: 'Simple tasks only' },
  { key: 'xkqwen36plus', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.6-plus:free' }, match: /^$/, label: 'Qwen3.6 Plus (xKiro)', tier: 'go', cost: 2, speed: 2, power: 4, badge: 'pro',
    best: 'Capable coding, good balance', weak: 'Slower, uses more credits' },
  { key: 'xkqwen36maxpreview', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.6-max-preview:free' }, match: /^$/, label: 'Qwen3.6 Max Preview (xKiro)', tier: 'plus', cost: 3, speed: 1, power: 5, badge: 'max',
    best: 'Strong coding and reasoning', weak: 'Slowest, uses the most credits' },
  { key: 'xkqwen3627b', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.6-27b:free' }, match: /^$/, label: 'Qwen3.6 27b (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Everyday coding and edits', weak: 'Can miss details on big tasks' },
  { key: 'xkqwen35plus', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.5-plus:free' }, match: /^$/, label: 'Qwen3.5 Plus (xKiro)', tier: 'go', cost: 2, speed: 2, power: 4, badge: 'pro',
    best: 'Capable coding, good balance', weak: 'Slower, uses more credits' },
  { key: 'xkqwen35omniplus', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.5-omni-plus:free' }, match: /^$/, label: 'Qwen3.5 Omni Plus (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Text and image tasks', weak: 'Can miss details on big tasks' },
  { key: 'xkqwen3635ba3b', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.6-35b-a3b:free' }, match: /^$/, label: 'Qwen3.6 35b A3b (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Everyday coding, quick', weak: 'Can miss details on big tasks' },
  { key: 'xkqwen35flash', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.5-flash:free' }, match: /^$/, label: 'Qwen3.5 Flash (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Fast small edits', weak: 'Simple tasks only' },
  { key: 'xkqwen35397ba17b', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.5-397b-a17b:free' }, match: /^$/, label: 'Qwen3.5 397b A17b (xKiro)', tier: 'go', cost: 2, speed: 2, power: 4, badge: 'pro',
    best: 'Big model, strong coding', weak: 'Slower, uses more credits' },
  { key: 'xkqwen35omniflash', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3.5-omni-flash:free' }, match: /^$/, label: 'Qwen3.5 Omni Flash (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Fast chat and images', weak: 'Simple tasks only' },
  { key: 'xkqwen3max', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3-max:free' }, match: /^$/, label: 'Qwen3 Max (xKiro)', tier: 'go', cost: 2, speed: 2, power: 4, badge: 'pro',
    best: 'Strong general coding', weak: 'Slower, uses more credits' },
  { key: 'xkqwenplus20250728', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen-plus-2025-07-28:free' }, match: /^$/, label: 'Qwen Plus 2025 07 28 (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Everyday coding and writing', weak: 'Can miss details on big tasks' },
  { key: 'xkqwen3coderplus', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3-coder-plus:free' }, match: /^$/, label: 'Qwen3 Coder Plus (xKiro)', tier: 'go', cost: 2, speed: 2, power: 4, badge: 'pro',
    best: 'Built for coding tasks', weak: 'Slower, uses more credits' },
  { key: 'xkqwen3vlplus', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3-vl-plus:free' }, match: /^$/, label: 'Qwen3 VL Plus (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Understands screenshots and images', weak: 'Can miss details on big tasks' },
  { key: 'xkqwen3omniflash', providers: ['xkiro'], fixed: { xkiro: 'qwen/qwen3-omni-flash:free' }, match: /^$/, label: 'Qwen3 Omni Flash (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Fast chat and images', weak: 'Simple tasks only' },
  { key: 'xkcommandaplus', providers: ['xkiro'], fixed: { xkiro: 'cohere/command-a-plus' }, match: /^$/, label: 'Command A Plus (xKiro)', tier: 'go', cost: 2, speed: 2, power: 4, badge: 'pro',
    best: 'Strong writing and coding', weak: 'Slower, uses more credits' },
  { key: 'xknorthminicode', providers: ['xkiro'], fixed: { xkiro: 'cohere/north-mini-code' }, match: /^$/, label: 'North Mini Code (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Small coding helper', weak: 'Can miss details on big tasks' },
  { key: 'xkcommandareasoning', providers: ['xkiro'], fixed: { xkiro: 'cohere/command-a-reasoning' }, match: /^$/, label: 'Command A Reasoning (xKiro)', tier: 'go', cost: 2, speed: 2, power: 4, badge: 'pro',
    best: 'Step-by-step reasoning', weak: 'Slower, uses more credits' },
  { key: 'xkcommandavision', providers: ['xkiro'], fixed: { xkiro: 'cohere/command-a-vision' }, match: /^$/, label: 'Command A Vision (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Reads images and screenshots', weak: 'Can miss details on big tasks' },
  { key: 'xkcommanda', providers: ['xkiro'], fixed: { xkiro: 'cohere/command-a' }, match: /^$/, label: 'Command A (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Solid everyday model', weak: 'Can miss details on big tasks' },
  { key: 'xkcommandatranslate', providers: ['xkiro'], fixed: { xkiro: 'cohere/command-a-translate' }, match: /^$/, label: 'Command A Translate (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Translation', weak: 'Simple tasks only' },
  { key: 'xknorthsmalltranslate', providers: ['xkiro'], fixed: { xkiro: 'cohere/north-small-translate' }, match: /^$/, label: 'North Small Translate (xKiro)', tier: 'free', cost: 1, speed: 5, power: 1, badge: 'fast',
    best: 'Quick translation', weak: 'Simple tasks only' },
  { key: 'xkcommandrplus082024', providers: ['xkiro'], fixed: { xkiro: 'cohere/command-r-plus-08-2024' }, match: /^$/, label: 'Command R Plus 08 2024 (xKiro)', tier: 'free', cost: 1, speed: 3, power: 3, badge: 'alt',
    best: 'Everyday writing and Q&A', weak: 'Can miss details on big tasks' },
  { key: 'xkcommandr082024', providers: ['xkiro'], fixed: { xkiro: 'cohere/command-r-08-2024' }, match: /^$/, label: 'Command R 08 2024 (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Quick everyday questions', weak: 'Simple tasks only' },
  { key: 'xkcommandr7b122024', providers: ['xkiro'], fixed: { xkiro: 'cohere/command-r7b-12-2024' }, match: /^$/, label: 'Command R7b 12 2024 (xKiro)', tier: 'free', cost: 1, speed: 5, power: 1, badge: 'fast',
    best: 'Tiny and fast', weak: 'Simple tasks only' },
  { key: 'xkayaexpanse32b', providers: ['xkiro'], fixed: { xkiro: 'cohere/aya-expanse-32b' }, match: /^$/, label: 'Aya Expanse 32b (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Many languages', weak: 'Simple tasks only' },
  { key: 'xkayavision32b', providers: ['xkiro'], fixed: { xkiro: 'cohere/aya-vision-32b' }, match: /^$/, label: 'Aya Vision 32b (xKiro)', tier: 'free', cost: 1, speed: 4, power: 2, badge: 'fast',
    best: 'Images in many languages', weak: 'Simple tasks only' },
  { key: 'xktinyayaglobal', providers: ['xkiro'], fixed: { xkiro: 'cohere/tiny-aya-global' }, match: /^$/, label: 'Tiny Aya Global (xKiro)', tier: 'free', cost: 1, speed: 5, power: 1, badge: 'fast',
    best: 'Tiny and fast chat', weak: 'Simple tasks only' },
  { key: 'xktinyayaearth', providers: ['xkiro'], fixed: { xkiro: 'cohere/tiny-aya-earth' }, match: /^$/, label: 'Tiny Aya Earth (xKiro)', tier: 'free', cost: 1, speed: 5, power: 1, badge: 'fast',
    best: 'Tiny and fast chat', weak: 'Simple tasks only' },
  { key: 'xktinyayafire', providers: ['xkiro'], fixed: { xkiro: 'cohere/tiny-aya-fire' }, match: /^$/, label: 'Tiny Aya Fire (xKiro)', tier: 'free', cost: 1, speed: 5, power: 1, badge: 'fast',
    best: 'Tiny and fast chat', weak: 'Simple tasks only' },
  { key: 'xktinyayawater', providers: ['xkiro'], fixed: { xkiro: 'cohere/tiny-aya-water' }, match: /^$/, label: 'Tiny Aya Water (xKiro)', tier: 'free', cost: 1, speed: 5, power: 1, badge: 'fast',
    best: 'Tiny and fast chat', weak: 'Simple tasks only' },
  { key: 'xksensenova68flashlite', providers: ['xkiro'], fixed: { xkiro: 'sensenova/sensenova-6.8-flash-lite' }, match: /^$/, label: 'Sensenova 6.8 Flash Lite (xKiro)', tier: 'free', cost: 1, speed: 5, power: 1, badge: 'fast',
    best: 'Very light, quick answers', weak: 'Simple tasks only' },
)

// Newer free models on xKiro. Stealth and "contributor" models may keep what is sent to them.
const XK_FREE = [
  ['stealth/crux-alpha:free', 'Crux Alpha', 'free', 3],
  ['stealth/glyph-cluster:free', 'Glyph Cluster', 'free', 3],
  ['stealth/iceman:free', 'Iceman', 'free', 3],
  ['reflection/beam-contributor:free', 'Beam Contributor', 'free', 3],
  ['recursive/flint-v1.1:free', 'Flint 1.1', 'free', 3],
  ['openai/gpt-6-luna:free', 'GPT-6 Luna', 'go', 3],
  ['openai/gpt-5.6-luna:free', 'GPT-5.6 Luna', 'go', 3],
  ['openai/gpt-6.1-terra:free', 'GPT-6.1 Terra', 'plus', 4],
  ['openai/gpt-5.6-terra:free', 'GPT-5.6 Terra', 'plus', 4],
]

// Every other xKiro model costs real money on the xKiro account, so these stay hidden until XKIRO_PAID=1 is set.
// Some also need a bigger plan on xKiro itself. Number = output price in US dollars per million tokens.
const XK_PAID = `
openai/gpt-6.3-astra|GPT-6.3 Astra|40
openai/gpt-6.2-astra|GPT-6.2 Astra|40
openai/gpt-6-astra|GPT-6 Astra|50
openai/gpt-6.2-sol|GPT-6.2 Sol|10
openai/gpt-6.1-sol|GPT-6.1 Sol|10
openai/gpt-6-sol|GPT-6 Sol|10
openai/gpt-5.6-sol|GPT-5.6 Sol|30
openai/gpt-6.1-terra|GPT-6.1 Terra (paid)|5
openai/gpt-5.6-terra|GPT-5.6 Terra (paid)|12
openai/gpt-6-luna|GPT-6 Luna (paid)|0.5
openai/gpt-5.6-luna|GPT-5.6 Luna (paid)|1.2
anthropic/claude-fable-5-2|Claude Fable 5.2|40
anthropic/claude-fable-5-1|Claude Fable 5.1|50
anthropic/claude-fable-5|Claude Fable 5|50
anthropic/claude-opus-5.5|Claude Opus 5.5|20
anthropic/claude-opus-5|Claude Opus 5|25
anthropic/claude-opus-4.8|Claude Opus 4.8|25
anthropic/claude-opus-4.7|Claude Opus 4.7|25
anthropic/claude-opus-4.6|Claude Opus 4.6|25
anthropic/claude-opus-4.5|Claude Opus 4.5|25
anthropic/claude-sonnet-5.5|Claude Sonnet 5.5|10
anthropic/claude-sonnet-5|Claude Sonnet 5|10
anthropic/claude-sonnet-4.6|Claude Sonnet 4.6|15
anthropic/claude-haiku-5.5|Claude Haiku 5.5|0.5
anthropic/claude-haiku-4.5|Claude Haiku 4.5|5
google/gemini-4-neon|Gemini 4 Neon|15
google/gemini-4-carbon|Gemini 4 Carbon|20
google/gemini-4-argon|Gemini 4 Argon|20
google/gemini-4-hydrogen|Gemini 4 Hydrogen|7.5
google/gemini-3.8-flash|Gemini 3.8 Flash|3.75
x-ai/grok-4.7|Grok 4.7|3
x-ai/grok-4.6|Grok 4.6|3
x-ai/grok-4.5|Grok 4.5|3
moonshotai/kimi-k3.1-pro|Kimi K3.1 Pro|10
moonshotai/kimi-k3|Kimi K3|16
moonshotai/kimi-k2.7-code-highspeed|Kimi K2.7 Code Highspeed|8
deepseek/deepseek-v4.1-flash-1214|DeepSeek V4.1 Flash 1214|1.2
deepseek/deepseek-v4.1-flash|DeepSeek V4.1 Flash|1.2
deepseek/deepseek-v4-flash-0731|DeepSeek V4 Flash 0731|0.6
deepseek/deepseek-v4-pro|DeepSeek V4 Pro|1.98
deepseek/deepseek-v4-flash|DeepSeek V4 Flash|1.2
deepseek/deepseek-v3.2|DeepSeek V3.2|0.6
deepseek/deepseek-chat-v3.1|DeepSeek Chat V3.1|0.95
z-ai/glm-5.4|GLM 5.4|4.4
z-ai/glm-5.3|GLM 5.3|4.4
z-ai/glm-5.3-flash|GLM 5.3 Flash|0.5
z-ai/glm-5.3-flashx|GLM 5.3 FlashX|1.25
z-ai/glm-5.3-flashx-legal|GLM 5.3 FlashX Legal|1.25
z-ai/glm-5.2|GLM 5.2|4.4
z-ai/glm-5.1|GLM 5.1|4.4
z-ai/glm-5-turbo|GLM 5 Turbo|4
z-ai/glm-5|GLM 5|3.2
z-ai/glm-5v-turbo|GLM 5V Turbo|4
minimax/minimax-m4|MiniMax M4|3.1
minimax/minimax-m3.1-flash|MiniMax M3.1 Flash|0.6
minimax/minimax-m3|MiniMax M3|1.2
minimax/minimax-m2.7|MiniMax M2.7|1.8
minimax/minimax-m2.7-highspeed|MiniMax M2.7 Highspeed|2.4
minimax/minimax-m2.5|MiniMax M2.5|1.2
minimax/minimax-m2.5-highspeed|MiniMax M2.5 Highspeed|2.4
minimax/minimax-m2.1|MiniMax M2.1|1.2
minimax/minimax-m2.1-highspeed|MiniMax M2.1 Highspeed|2.4
minimax/minimax-m2|MiniMax M2|1.2
tencent/hy4|Hy4|2.501
tencent/hy4-flash|Hy4 Flash|0.281
tencent/hy4-preview|Hy4 Preview|2.501
tencent/hy3|Hy3|0.58
tencent/hy-mt3-30b-a3b|Hy MT3 30B|0.295
tencent/hy-mt3-7b|Hy MT3 7B|0.295
tencent/hy-mt3-1.8b|Hy MT3 1.8B|0.177
xiaomi/mimo-v2.6-pro|MiMo V2.6 Pro|0.87
xiaomi/mimo-v2.6-flash|MiMo V2.6 Flash|0.28
qwen/qwen4-max|Qwen4 Max|4.275
qwen/qwen3.8-max-prime|Qwen3.8 Max Prime|12
qwen/qwen3.8-max|Qwen3.8 Max (paid)|6
qwen/qwen3.8-2.4t-a95b|Qwen3.8 2.4T|6
qwen/qwen3.7-max|Qwen3.7 Max (paid)|4.425
qwen/qwen3.7-plus|Qwen3.7 Plus (paid)|1.28
qwen/qwen3.6-plus|Qwen3.6 Plus (paid)|1.95
qwen/qwen3.6-flash|Qwen3.6 Flash|1.125
qwen/qwen3.6-27b|Qwen3.6 27B (paid)|2.43
qwen/qwen3.5-397b-a17b|Qwen3.5 397B (paid)|3.6
qwen/qwen3.5-plus|Qwen3.5 Plus (paid)|1.8
qwen/qwen3.5-122b-a10b|Qwen3.5 122B|2.08
qwen/qwen3.5-27b|Qwen3.5 27B|2.6
qwen/qwen3-coder|Qwen3 Coder|1
qwen/qwen3-coder-flash|Qwen3 Coder Flash|0.975
qwen/qwen3-vl-235b-a22b-instruct|Qwen3 VL 235B|1.9
qwen/qwen3-vl-8b-instruct|Qwen3 VL 8B|0.75
inclusionai/ling-3.1-flash-1019|Ling 3.1 Flash 1019|0.9
inclusionai/ling-3.1-flash|Ling 3.1 Flash|0.9
meta/muse-spark-1.3|Muse Spark 1.3|4.25
meta/muse-spark-1.3-contributor|Muse Spark 1.3 Contributor|0.2
meta/muse-spark-1.2|Muse Spark 1.2|4.25
meta/muse-spark-1.2-contributor|Muse Spark 1.2 Contributor|0.2
meta/muse-spark-open|Muse Spark Open|4.25
nvidia/nemotron-3.5-super-vl|Nemotron 3.5 Super VL|0.5
nvidia/nemotron-3-ultra|Nemotron 3 Ultra|2.4
nvidia/nemotron-3-nano-omni|Nemotron 3 Nano Omni|0.2
meituan/longcat-2.0|LongCat 2.0|3
`.trim().split('\n').map((l) => l.split('|'))

const xkKey = (kind, id) => `xk${kind}${id.replace(/:free$/, '').split('/').pop().replace(/[^a-z0-9]/gi, '')}`
const xk = (kind, id, label, tier, cost, power, speed, best, weak, paid) => ({
  key: xkKey(kind, id), providers: ['xkiro'], fixed: { xkiro: id }, match: /^$/, label: `${label} (xKiro)`, tier, cost, speed, power,
  badge: power >= 5 ? 'max' : power === 4 ? 'pro' : speed >= 4 ? 'fast' : 'alt', best, weak, paid,
})
CATALOG.push(...XK_FREE.map(([id, label, tier, power]) => xk('f', id, label, tier, tier === 'plus' ? 2 : 1, power, 3, 'Free on xKiro, everyday coding', /stealth|contributor/.test(id) ? 'May keep what you send' : 'Free offer, may end', false)))
CATALOG.push(...XK_PAID.map(([id, label, price]) => {
  const p = Number(price)
  const [tier, cost, power, speed] = p <= 1.5 ? ['go', 1, 2, 5] : p <= 5 ? ['plus', 3, 3, 3] : p <= 12 ? ['pro', 5, 4, 3] : ['max', 10, 5, 2]
  return xk('p', id, label, tier, cost, power, speed, power >= 4 ? 'Hard coding and big projects' : power === 3 ? 'Full features and fixes' : 'Quick, low-cost work', cost >= 5 ? 'Uses many credits' : 'Simpler than the biggest models', true)
}))

const RANK = { free: 0, go: 1, plus: 2, pro: 3, max: 4 }
export const tierRank = (t) => RANK[t] ?? 0
export const isCatalogId = (id) => /^[a-z0-9]+::[a-z0-9]+$/i.test(String(id || ''))
export const entryFor = (id) => CATALOG.find((e) => `${e.providers[0]}::${e.key}` === id || id === `cat::${e.key}`)
export const catId = (e) => `cat::${e.key}`
export const hasKey = (p) => !!(PROVIDERS[p] && process.env[PROVIDERS[p].env])

const cache = new Map() // provider -> { at, ids }
async function providerModels(p) {
  const c = cache.get(p)
  if (c && Date.now() - c.at < 3600e3) return c.ids
  try {
    const r = await fetch(`${PROVIDERS[p].base}/models`, { headers: { Authorization: `Bearer ${process.env[PROVIDERS[p].env]}` }, signal: AbortSignal.timeout(10000) })
    const j = await r.json()
    const arr = Array.isArray(j) ? j : (j.data || [])
    const ids = arr.map((m) => String(m.id || '').replace(/^models\//, '')).filter(Boolean)
    if (ids.length) { cache.set(p, { at: Date.now(), ids }); return ids }
  } catch (e) { console.log(`[catalog] ${p} model list failed: ${e.message}`) }
  return c?.ids || []
}
// real id on a provider, or null
export async function resolve(entry, p) {
  if (!hasKey(p)) return null
  if (entry.paid && process.env.XKIRO_PAID !== '1') return null
  if (entry.fixed?.[p]) return entry.fixed[p]
  const ids = await providerModels(p)
  const hit = ids.filter((i) => entry.match.test(i))
  return hit.sort((a, b) => a.length - b.length)[0] || null
}
// everything the person can pick right now (a key is set and the model really exists there)
export async function availableCatalog() {
  const out = []
  for (const e of CATALOG) {
    let from = null
    for (const p of e.providers) { if (await resolve(e, p)) { from = p; break } }
    if (from) out.push({ id: catId(e), label: e.label, tier: e.tier, cost: e.cost, speed: e.speed, power: e.power, badge: e.badge, best: e.best, weak: e.weak, provider: PROVIDERS[from].name })
  }
  return out
}

// Auto: models it can switch between (free-tier keys that are set). Groq is always in the pool.
export async function autoPool() {
  const pool = [{ groq: true }]
  for (const e of CATALOG) {
    if (!e.auto) continue
    for (const p of e.providers) {
      const real = await resolve(e, p)
      if (real) { pool.push({ p, real }); break }
    }
  }
  return pool
}
