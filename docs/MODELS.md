# Provider model catalog

Verified against official documentation on 2026-09-26. Provider account access remains separate from catalog support. No paid completion was made during verification.

## Current choices

- Claude: Sonnet 5 (balanced default), Haiku 4.5 (fast), Opus 5.5 (complex work), Fable 5.1 (explicit choice for demanding work). The first, third and fourth have 1M-token contexts; Haiku has 200K. New Claude generations omit sampling parameters; Haiku retains temperature. [Official catalog](https://platform.claude.com/docs/en/models/overview)
- OpenAI: GPT-6 Sol (balanced), Luna (fast), Astra (explicit choice for demanding work), each with a 1,050,000-token context. [Sol](https://developers.openai.com/api/docs/models/gpt-6-sol), [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna), [Astra](https://developers.openai.com/api/docs/models/gpt-6-astra)
- Gemini: 3.8 Flash and 3.5 Flash-Lite are stable; 3.1 Pro is explicitly labeled Preview. 2.5 Pro remains a legacy stable choice for existing selections; provider access can be restricted. [Official catalog](https://ai.google.dev/gemini-api/docs/models). Flash and Flash-Lite input limits are 1,048,576 tokens. [Flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash), [Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite)

Studium deliberately retains its smaller 24K-token note-context budget for predictable study requests. Published context capacity does not imply the app sends that much material.

## Request compatibility

OpenAI ordinary requests, streamed grading/generation and vision OCR share one builder. Sol/Luna use `reasoning_effort: none` to preserve the previous fast, non-reasoning workflow. Astra uses `low`, omits temperature, and reserves 4,096 extra completion tokens for reasoning. This reserve is an application choice and does not guarantee enough reasoning budget for every task. Chat Completions remains supported for these text/image requests; Studium does not use OpenAI tool calls. [Migration guidance](https://developers.openai.com/api/docs/guides/latest-model). `max_completion_tokens` includes both reasoning and visible output. Empty/refused text is surfaced as an error. [Request reference](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)

Gemini 3 requests leave temperature at its provider default, as recommended for reasoning. Freeform explanations no longer force JSON output. Structured requests retain JSON/schema constraints, and response extraction excludes thought parts. [Gemini 3 guidance](https://ai.google.dev/gemini-api/docs/gemini-3)

## Saved selections and availability

Old Sonnet/Opus, GPT-4o/mini and Gemini Flash IDs migrate within their provider and workload tier. Haiku retains its dated snapshot. Existing Gemini 2.5 Pro selections are preserved rather than silently moved to a preview. Historical token usage remains recorded under the original model ID.

Astra, Fable and Gemini Pro Preview require explicit selection and are excluded from automatic fallback candidates. OpenAI-compatible endpoint configuration and transport remain intact; actual host pricing may vary.

Settings diagnostics use provider model lists, not paid inference. Failed, empty or paginated/incomplete lists leave availability unverified, rather than declaring a model unavailable. Haiku's documented alias is accepted alongside its snapshot. Listing does not prove a successful completion or establish a spending entitlement.

## Validation

`node tests/models.test.js`, `node tests/model-transport.test.js`, and `node tests/diagnostics.test.js` cover sampling, normal/stream/OCR request bodies, saved-ID migration, preview flags, response extraction and partial-list behavior using local fixtures. These checks do not measure model answer quality or account access. Validate representative study tasks after configuring a provider; AI grades remain model assessments, not ground truth.
