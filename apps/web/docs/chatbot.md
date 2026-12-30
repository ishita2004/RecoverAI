# The chatbot (Ask RecoverAI)

The chatbot answers questions about the claims and about the rules of the company. It only reads. LangGraph runs its steps:

```mermaid
---
config:
  flowchart:
    curve: linear
---
graph TD;
	__start__([<p>__start__</p>]):::first
	check_role(check_role)
	understand(understand)
	find(find)
	write(write)
	check(check)
	show(show)
	remember(remember)
	__end__([<p>__end__</p>]):::last
	__start__ --> check_role;
	check -.-> find;
	check -.-> show;
	check_role -.-> remember;
	check_role -. &nbsp;go on&nbsp; .-> understand;
	find -.-> show;
	find -.-> write;
	show --> remember;
	understand -. &nbsp;go on&nbsp; .-> find;
	understand -.-> remember;
	write --> check;
	remember --> __end__;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

| Step | What it does |
|---|---|
| `check_role` | Answers hello, thanks, bye and "what can you do" with fixed words, without AI. Says no if the question is not for this role, or if it asks to do something |
| `understand` | Finds the case the question is about, also from the memory of the talk. Answers the questions on the buttons and an overview of a case from the records |
| `find` | Looks up the notes that fit best (BM25), only in what this role may see |
| `write` | The AI model writes an answer from these notes |
| `check` | Takes out every sentence that its notes do not prove. If nothing is left, or the notes did not answer it, the graph goes back to `find` once. It does not go back when the AI says that the question has nothing to do with our work |
| `show` | Puts the answer and its sources together. Without the AI model it shows the records. For a question about something else, such as the weather, it says what it can help with |
| `remember` | Keeps the question and its case for the next question, never the claims |

## Where the knowledge comes from

1. The papers, amounts, letters, payments and decisions of the cases. The admin gets none of these.
2. The company guides in `local-api/guides`. A copy goes to the folder `company-guides` in Azure Blob Storage. The first lines of each file say which roles may read it.
3. 33 old cases, which are invented.

| Guide | Who may read it |
|---|---|
| [Recovery guide](../local-api/guides/recovery-guide.md) | specialist, manager, legal, finance, compliance, admin |
| [Word list](../local-api/guides/word-list.md) | specialist, manager, legal, finance, compliance, admin |
| [Approval rules](../local-api/guides/approval-rules.md) | specialist, manager, legal, finance, compliance, admin |
| [Evidence guide](../local-api/guides/evidence-guide.md) | specialist, manager, legal, compliance |
| [Court and time limit guide](../local-api/guides/court-and-time-limits.md) | legal, manager, compliance |
| [Payment guide](../local-api/guides/payment-guide.md) | finance, manager, compliance |
| [Website help](../local-api/guides/website-help.md) | admin |

To change a guide or add one, edit or add a file in `local-api/guides` and run `start-docker.cmd`.

Temporal runs the long process of a case, which can wait for days. LangGraph runs the short steps of one answer.
