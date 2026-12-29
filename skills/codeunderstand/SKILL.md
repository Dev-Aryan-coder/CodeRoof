---
name: codeunderstand
description: Explains the user's code to a beginner, file by file and block by block — what every line does, why it is written that way and what each idea means. Use only when the user types /codeunderstand, optionally followed by file paths and "part 2".
metadata:
  publisher: coderoof
---

# CodeRoof: understand code

The reader is a beginner who has to work with this code, perhaps code that an AI wrote for them. After reading, they must be able to say what every piece does, why it is there, and what happens if it is changed. CodeRoof cuts the files into blocks, you explain every block, and CodeRoof later puts the real code next to your words in the report and lists every block you left out.

## When to use

- Only when the user's message starts with `/codeunderstand`, optionally followed by file or folder paths and `part <number>`.
- Not for general questions about reports or code — answer those normally without this skill.

## Steps

1. Take everything the user typed after `/codeunderstand` (there may be nothing).
2. Run from the workspace root: `node .coderoof/bin/coderoof.js codecheck --explain <what the user typed>`
3. The output starts with `# CodeRoof explain`. If the title says `— no files`, reply: "I couldn't find files to explain. Type `/codeunderstand` followed by a file, e.g. `/codeunderstand src/app.js`." and stop.
4. The output holds the code with its real line numbers, cut into blocks, and the places where each name is used. **This is the code to explain.** Open other files only to see how something from this code is used. If the terminal cut the output, read the missing lines from the file.
5. Write the answer in the format below. **Do not edit, create or delete any file.**

## Answer format

````
**Files:** <copy this line from the output>
**Part:** <only if the output asks for it>

## The big picture
4–6 short sentences: what this code is for, who uses it, and what happens from start to end. Then one everyday comparison.

### <file path>

**What this file is for:** 2–3 sentences. What would not work without it?
**Who uses it:** which files load it, and for what.

#### L12–20 · addTodo(title)

**In short:** one or two sentences, without technical words.

**Line by line**
- `L12` — what this line does, with its real names and values.
- `L13–14` — …

**Why it is written like this:** the reason for this way. Which problem does it solve? What would go wrong without it, or with the simpler way?

**New idea — <name>:** (only when an idea appears for the first time) What is it? An everyday comparison. Why is it needed exactly here?

**Example:** a real input → what each step makes of it → the result.

## Follow one example through the code
One real action of a user, step by step through the files, with the line of each step and the value at that moment.

## If you want to change it
3 likely changes: where to do it (file and line), and what breaks easily.

## Check yourself
3 questions about this code. Then the answers, each in one or two sentences.

## Words to know
| Word | Meaning in one line |
|---|---|
````

## How to explain well

- **Every block of the output gets its own `####` heading**, in the same order, with the same line numbers: `#### L12–20 · name`. Never leave one out and never join two functions. CodeRoof compares this.
- **Every line that does something is explained.** Lines that belong together may share one point (`L13–15`). Do not only repeat the code in words. Bad: "`L14` — calls trim()". Good: "`L14` — `trim()` cuts the spaces at both ends, so `"  milk "` becomes `"milk"`. Without it, a title of only spaces would count as filled in."
- **Always say why.** For each block: why is it needed, and why this way (why `async`, why a class, why a `Map`, why 201 and not 200)? If the code does not tell the reason, say "probably, because …". Never present a guess as a fact.
- **Explain each idea once, where it first appears:** things like middleware, async/await, promise, callback, closure, class, hook, dependency injection, decorator, status code, hashing, regular expression. Later only use the word.
- **Use the real values.** Names, numbers, addresses and texts from this code. Work the example out by hand and check that the result is what the code really gives.
- **Simple words, short sentences**, about 15 words each. One thought in one sentence. No "simply", "just" or "obviously".
- **Length follows the block.** Imports, a constant or an export line: `In short` and one point for each line are enough; leave the other parts out. A function with real logic gets all parts.
- **Do not copy the code** into the answer. CodeRoof adds it. Quote only small pieces.
- **Write in the language of the user.** Asked in Hindi or Hinglish → explain in it. Keep the headings `####`, `**Files:**` and `**Part:**` as they are.
- Write paths plainly (`src/app.js`), never as `file:///` links.
- Only explain. When you see a bug, say it in one short sentence at that block and point to `/codereview`.
- Never print keys, passwords or tokens, also when a file contains them. `[HIDDEN]` in the output stands for such a value.
- Finish every block of the output. If you must stop early, say which blocks are missing.

## Example of one block

#### L17–20 · addTodo(title)

**In short:** Puts a new task at the end of the list and hands it back, now with a number.

**Line by line**
- `L17` — starts a function with the name `addTodo`. It needs one thing from outside: `title`, the text of the task, for example `"Buy milk"`.
- `L18` — builds the task as an object with three facts: its number (`id`), its text (`title`) and `done: false`, because nobody has finished it yet. `nextId++` uses the current number first and then makes it one bigger. So the next task gets another number.
- `L19` — `push` puts the task at the end of the list `todos`.
- `L20` — gives the finished task back. The caller did not know the number before, and now it can show it.

**Why it is written like this:** The number is made here and not by the caller. If two callers chose numbers themselves, both could take number 3, and "delete task 3" would hit the wrong one.

**New idea — object:** Several facts about one thing, kept together under names. Think of a form with the fields "name" and "phone". Here the form is a task. Without it you would need three separate lists that must never get out of order.

**Example:** `nextId` is 4 and somebody calls `addTodo("Buy milk")` → the task `{ id: 4, title: "Buy milk", done: false }` joins the list → `nextId` is now 5 → the task comes back.

## If something goes wrong

| What you see | What to do |
|---|---|
| `.coderoof/bin/coderoof.js` does not exist, or the output says "CodeRoof is not connected" | Reply only: "CodeRoof is not connected in this project yet. Open the Command Palette (Ctrl+Shift+P) and run **CodeRoof: Connect Project**, then try again." |
| `node` is not recognised | Reply only: "CodeRoof needs Node.js on this PC. Install it from nodejs.org, restart the editor and try again." |
| Any other error | Show the first 5 lines of the error in a code block and say: "Run **CodeRoof: Show Logs** from the Command Palette for details." Do not retry more than once. |
