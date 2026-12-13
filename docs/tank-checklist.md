# Tank inspection checklist

The **Tank Inspection - Integrity Report Companion** template contains 32 YES/NO inspection points selected by MTCS, with independently rewritten prompts and section names. It uses the existing inspection name, facility, inspector, date, comments and photo fields.

Select it under **New inspection**. Admins can edit questions under **Checklists** and assign the template to clients through existing client template assignments.

The PDF uses the MTCS blue (#548DD4), numbered section bands and a RESULT column with labeled YES/NO badges. The summary counts answered items, findings, open actions, omissions and photos. Each finding has an amber result and a text marker for grayscale printing. The default checklist with all YES answers occupies two pages. Findings and photos can add pages.

Use **Review report** to check findings and omissions. Only questions answered YES or NO appear in the PDF. Notes and photos associated with unanswered items stay in the draft. Completion requires a YES or NO for every tank question. Select **Complete inspection** to finish. Downloading or emailing a PDF preserves the inspection status. Drafts are marked in the PDF, filename, email subject and body.

## Finding rules

In **Checklists**, each question can flag YES, flag NO or collect information only. The default is NO. The existing monthly stormwater questions about damage and pollutant evidence and the SPCC question about dry or dead vegetation default to YES when their wording matches the stock template. Check custom wording and imported questions individually. The recommendation belongs to the question and can be edited by an administrator.

## Data and deployment

Startup creates the tank template in a transaction if no tank template exists. For an existing tank template, an exact-match upgrade rewrites only the original, unedited prompts and section names. Question IDs, answers, order and recommendations are preserved. Administrator customizations are retained. No tank-specific database columns are added, and client assignments stay unchanged.

All checklist screens and PDFs now share the approved MTCS blue style, including SPCC, monthly stormwater, custom templates and the comprehensive annual stormwater evaluation. The checklist builder and saved inspection view use the same numbered section headers and response badges. Form routes retain their identity during saves and wait for inspections to load before restoring edit screens. Save failures propagate to the UI.

`server/mtcs-pdf.ts` owns page layout, wrapping, section headers, result badges and footers. `server/checklist-pdf.ts` groups findings with their own recommendations, notes, photos and any recorded closeout. Other supporting evidence follows the checklist. The annual stormwater evaluation separately includes answered discharge, control and industrial-area questions, explicit N/A responses, entered weather and notes, and a certification statement with a blank signature line.

Railway's Nixpacks install step explicitly includes development dependencies so tsx and Vite are available when NODE_ENV is production. The runtime start command remains unchanged.

## Validation

Use Node 20 (as specified in .node-version), then:

```sh
npm ci
npm run check
npm test -- tests/tank.test.ts tests/reporting.test.ts --hookTimeout=45000
npm run build
```

The isolated tank tests use a temporary SQLite database and Express app. They cover preserved existing records, repeatable seeding, administrator edits, YES/NO persistence, optional notes, access restrictions, draft/completed state, all four checklist PDF types, and authenticated annual stormwater export with long notes. They send no email. The older api.test.ts suite targets an external server on port 5000 and is separate.

Browser checks: start an inspection, record YES/NO answers, save, reopen and refresh the edit URL, then export. Review the builder, saved inspection view and annual stormwater form on desktop and mobile. For PDF QA, render representative SPCC (82 questions), monthly stormwater (18), tank (32), custom and annual reports. Check every page, question text, notes, photo count, recommendation content, certification text, page numbering and footer clearance, including text longer than a page.
