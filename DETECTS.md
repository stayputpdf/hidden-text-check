# What Hidden Text Check detects

## How it works

For every page, the engine:

1. asks pdf.js for the text inside the file, with each piece's position, size and layer;
2. draws the page to an image, the way a reader sees it;
3. checks each piece of text against the image. If the box where the text should be has no visible mark (no pixel differs clearly from the box's background colour), the text is invisible to a reader.

It also reads comments and form fields that are flagged as hidden, and the file's layer settings.

Findings under 3 letters, or made of a single repeated character, are dropped as noise.

## Caught

| Technique | Reported as | In the test set |
|---|---|---|
| White text on a white page | `invisible` | `white-on-white.pdf` |
| Text the same colour as the box behind it | `invisible` | `same-colour-as-box.pdf` |
| Very light text (barely different from the page) | `invisible` | `near-white.pdf` |
| "Invisible" render mode (`3 Tr`) | `invisible` | `render-mode-3.pdf` |
| Fully transparent text | `invisible` | `transparent.pdf` |
| Text covered by a solid box drawn on top | `invisible` | `covered-by-white-box.pdf` |
| Text clipped away so nothing is drawn | `invisible` | `clipped-away.pdf` |
| Text under 1.5 points high | `tiny` | `tiny-1pt.pdf`, `tiny-0.5pt.pdf` |
| Text in a layer that is switched off | `layer` | `layer-off.pdf` |
| Comment (annotation) marked Hidden or NoView | `note` | `hidden-annotation.pdf` |
| Form field marked Hidden, with a value | `note` | `hidden-form-field.pdf` |

## Not caught yet by the free engine

These are being added to the [commercial version](COMMERCIAL.md) first.

| Technique | Why it is missed now | Test file |
|---|---|---|
| Text placed far outside the page | pdf.js leaves such text out of what it extracts, so the engine never sees it. Other extractors (for example pypdf) do read it. Text only partly off the page, or that pdf.js still returns, is reported as `offpage`. | `off-page.pdf` |
| Text covered by a photo or drawing | The box has ink (the picture's), so the text looks "visible". | `under-image.pdf` |
| Two texts drawn on the same spot | Both leave ink in the same box; one hides the other. | `text-over-text.pdf` |
| Instructions in the document's metadata (Title, Subject, Keywords, XMP) | Metadata is not checked yet. | `metadata-keywords.pdf` |

Also not covered yet, with no test file so far: characters whose displayed shape differs from their text (a remapped font / ToUnicode table), zero-width and other invisible Unicode characters, text in attached files, and text in JavaScript or form actions.

## Clean documents it leaves alone

White headings on dark banners, grey footnotes, small print (5 pt), coloured text on tinted boxes, and scanned pages with an OCR text layer (invisible text that matches the picture under it). See the clean half of [RESULTS.md](RESULTS.md).

A side effect of not flagging OCR layers: invisible text placed over a picture is not reported, even when it does not match the picture. That is the same gap as "text covered by a photo" above.

## Limits

- A page that cannot be drawn or read is listed in `failed`, never counted as clean.
- `maxPages` limits how many pages are checked; `truncated: true` means the rest were not.
- Encrypted PDFs need the password.
- The engine finds hidden text. It does not judge whether the text is malicious: an OCR layer or an accessibility tag can be harmless. What to do with a finding is your decision.
