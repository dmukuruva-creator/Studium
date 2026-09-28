# Token economy — further savings for Studium

*2026-09-27. A proposal for additional savings after 17; individual future features need their cycle scope. Cycle 17 shipped
section rotation, a per-section question bank, cache-friendly requests with a usage ledger, economy
generation and a daily cap (`.cycle/cycles/cycle-17/`). Every saving below is **inferred** unless
it says measured. The cycle 17 usage ledger (Settings › Token economy) exists so these can be
measured, not guessed.*

## Pressure-test amendment — 2026-09-27

The [revised weekly-flow plan](PLAN_WEEKLY_FLOW_AND_NAVIGATION.md) governs the proposed
sequence and trust boundaries here. Resolve cycle 17's source-identity, retirement-durability
and budget-contract findings before adding dependent automation. Automatic source checks
are not mathematical verification. Background top-ups are off unless separately and
explicitly authorized within a bounded job. Cycle 18 reserves estimated input and maximum output before each dispatch, including retries.
Failed or interrupted requests retain a conservative estimate. This remains an approximate
token limit, not a hard billing or dollar guarantee.

Essential provenance and user decisions are durable study data; optional reusable output
bodies are caches. Neither reducing token use nor stable flashcards establishes learning.

## The principle

A token is worth spending on one of three things: **new material** (a first explanation of a
section), **a fresh retrieval prompt** (a question you have not seen recently), or **judgement on
your own attempt** (grading a proof). Anything else is a repeat and should come from storage or run
without AI. The methods below are ordered by how much repeat spending each removes, per unit of
effort.

## 1. Store every reusable AI output (answers your question: yes)

**Stored today (measured in code):**
- cards
- the concept map
- OCR transcriptions (saved into the document)
- leech rephrasings (saved into the card)
- **generated free-recall questions** (question bank, cycle 17)

**Thrown away after use (measured in code):**
- cloze sets
- weak-topic questions in review sessions
- timed-test questions
- section explanations ("Understand a section")
- worked solutions

**Proposal: one artifact cache.** Generalise the cycle 17 bank into one store keyed by artifact kind,
stable source identity, source/dependency revision hashes, prompt and rubric/grader versions,
exact problem/input and actual model identity. Model tier alone is not a sufficient cache key. The cache key follows these rules:
- A section edit invalidates its own and dependent artifacts. If dependencies are unknown,
  conservatively invalidate generated artifacts for the document.
- A prompt change invalidates only that kind.
- An economy-tier artifact can be upgraded later without being confused with a selected-model one.

| Artifact | Reuse rule | Condition or limitation |
|---|---|---|
| Cloze sets | Bank like questions; 3-day spacing | Cloze already grades without AI. Only generation costs. |
| Weak-topic questions | Bank under the topic's section | Same as free recall. |
| Timed-test questions | Draw from the bank first; generate only the shortfall | A test is a sample of retrieval prompts. |
| Section explanation | Cache until sources/dependencies or generation settings change; regeneration is explicit | Reading the same explanation twice is fine. The retrieval that follows is what must stay fresh. |
| Worked solution | Cache by full problem, assumptions, sources and generator version | Similar wording with different assumptions must not reuse a solution. |
| Grading of a specific answer | Cache by question/key revision, answer, source, rubric, grader and model version | Reuse feedback only under the same checking contract; log a new attempt/exposure separately. |
| Explain-back feedback | **Do not cache** | It is judgement on a unique attempt. |

**Storage.** Keep localStorage for small indexes and move artifact bodies to IndexedDB, which the
docs and cards already use. localStorage (~5 MB) is the ceiling cycle 17's 1,500-question cap was
sized against (~1 MB). Disposable unaccepted output bodies may stay out of backups. Accepted or edited items,
source/week assignments, retirement decisions and attempt history must survive backup/restore
and cache eviction. Recheck course permissions before reuse and every outbound call.

**Expected effect (inferred).** Repeat spending on explanations and solutions goes to near zero.
Cloze and test costs fall roughly in proportion to how often you revisit a section.

## 2. Deliberate card creation, without a section-mastery shortcut

A useful question can suggest a compact learner-written recall prompt. Offer an editor and
an explicit save action, deduplicate it against the existing deck, and preserve its source.
Saving an AI-written question unchanged does not make it self-authored. If such material is
permitted and explicitly retained, label its AI origin; do not replace the 26F manual-first
card workflow by assumption. Full proofs and transfer tasks should not become memorized
answer cards merely because a provisional score was high.

FSRS schedules cards. Stable cards do **not** establish section mastery or justify skipping
all questions from a section. Preserve delayed cumulative and mixed-topic practice; use
recorded unaided reasoning/transfer evidence separately. A lapsing card can suggest a new
attempt, but neither that suggestion nor a changed prompt establishes transfer.

This replaces the earlier proposal to suppress generation on “secure” sections. It is a
planning correction, not a scheduler change.

## 3. Local retrieval (RAG) instead of sending whole sections

Studium is stdlib-only with no embeddings. A **lexical** retriever (BM25 over sections and
paragraphs) is roughly 60 lines of JS, needs no dependency and makes no network call. Two uses:
- **Grading and explanations:** send only the 2–4 paragraphs most relevant to the question, instead
  of `src.slice(0, 5000)`. Expected: 50–80 % less grading input (inferred; measure with the ledger).
- **Weak-topic questions:** retrieve the passages for the weak topic instead of whole sections.

Embeddings would retrieve better on paraphrase-heavy subjects (philosophy, sociology) but cost a
call per section, re-indexed whenever notes change. Recommendation: BM25 first, and consider
embeddings only if the ledger shows retrieval misses.

## 4. Section digests: compress once, generate many times

For long notes, one call produces a **digest** per section: the definitions, statements, and key
steps of each proof, verbatim where exactness matters. It is cached by content hash (§1).
Generation and grading then read the digest (~20–30 % of the original) instead of the notes.

- Risk: a digest can drop a hypothesis. Mathematics must be quoted, never paraphrased, and a digest
  is shown to you once for approval before it is used. This matches the workspace rule that
  assistant output is not knowledge until it passes a check.
- Expected: large savings on repeat generation for long sections (inferred).

## 5. Batch APIs for pre-baking

Anthropic Message Batches and OpenAI Batch process requests asynchronously at a discounted rate
(check current terms before relying on the figure). A "prepare next week" button could queue the
coming week's question banks and digests overnight.
- Trade-off: results arrive in hours, not seconds.
- Needs a small server-side poller in `studium_server.py`: stdlib only, and still local.

## 6. Cascades and local models

- **Grading cascade:** the deterministic check first (numeric and cloze already run without AI).
  Then self-rating. Then the economy model. The selected model only when the economy grader is
  unsure or you dispute the grade.
- **Local model:** an OpenAI-compatible local endpoint (Ollama, LM Studio) costs nothing per token.
  Economy mode already keeps a local model local. Cloze and recall generation on a local 30B-class
  model is a reasonable default; judging proofs is not.

## 7. Smaller outputs

- Output tokens cost more than input on every current frontier price list.
- Ask for terse model answers with steps only where the question is multi-step (the Bloom level
  says which), and drop `hint` unless you open hints.
- Expected: 20–40 % fewer output tokens per question (inferred).

## 8. Guardrails that stay

- Course AI permissions are untouched by every method above. Manual-only notes never enter a
  digest, an index sent anywhere, or a batch job.
- Retrieval practice stays manual-first, per the 26F workflow: cached artifacts reduce cost, never
  the effort of your own attempt.
- No invented prices in the app. If cost in dollars is wanted, add a user-editable price table.

## Suggested order

| Cycle | Contents | Why first |
|---|---|---|
| 18 | Artifact cache (§1) for cloze, weak-topic questions, test draws, explanations, solutions and identical-answer grading; move bank bodies to IndexedDB | Largest repeat spend, same mechanism as the cycle 17 bank |
| 19 | BM25 retrieval for grading and explanations (§3); "Keep as cards" and FSRS-secure skipping (§2) | Cuts grading input, and moves mature material to free review |
| 20 | Digests with approval (§4); output trimming (§7) | Needs the cache and the ledger to prove it is worth the risk |
| Later | Batch pre-baking (§5); grading cascade (§6) | Server work; only if the ledger shows the spend justifies it |

**Measure between cycles.** A week of real use with the cycle 17 ledger will show where tokens
actually go. Re-order this list from that, not from this document.
