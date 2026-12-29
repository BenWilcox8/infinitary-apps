import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { seedRepo } from "./githubStub";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot, regionShot, themed } from "./pictures";
import { seedProject } from "./projectSeed";
import { promptInput } from "./prompt";
import * as S from "./scenarios/planCritique";
import { cardReply, clickInBody, shownCard, shownEntry } from "./stack";
import { commandSearch, pressWindowKey } from "./windowKeys";

// Throwaway pictures, never committed. SIZE is the window, LABEL the files' prefix.
const words = S as unknown as Record<string, string>;
const AFTER = Boolean(words.PLAN_CRITIQUE_CLEAR_WORDS);

const STATES: { name: string; press?: string; until: string }[] = [
  { name: "ready", until: "" },
  { name: "revised", press: "Look hard at the docs part", until: S.PLAN_CRITIQUE_FOLD },
  { name: "running", press: S.PLAN_CRITIQUE_HOLD_WORDS, until: "" },
  { name: "not-run", press: S.PLAN_CRITIQUE_BLOCK_WORDS, until: S.PLAN_CRITIQUE_BLOCKED_REASON },
  ...(words.PLAN_CRITIQUE_CLEAR_WORDS
    ? [
        { name: "clear", press: words.PLAN_CRITIQUE_CLEAR_WORDS, until: "found no problem" },
        {
          name: "asks",
          press: words.PLAN_CRITIQUE_ASK_WORDS,
          until: words.PLAN_CRITIQUE_QUESTION as string,
        },
      ]
    : []),
];

const RUNS = [
  ...STATES.map((state) => ({ state, width: 1440, height: 900, suffix: "" })),
  ...STATES.filter((state) => ["revised", "not-run"].includes(state.name)).map((state) => ({
    state,
    width: 800,
    height: 700,
    suffix: "-800",
  })),
];

test.describe.configure({ mode: "serial" });

for (const { state, width, height, suffix } of RUNS)
  test(`picture ${state.name}${suffix}`, async ({}, testInfo) => {
    const OUT = join(testInfo.project.outputDir, "critique-shots");
    mkdirSync(OUT, { recursive: true });
    test.setTimeout(240_000);
    const userDataDir = scratchDir("infinitary-critique-pictures-");
    const repo = seedRepo(userDataDir);
    const db = openDatabase(userDataDir);
    seedProject(db, {
      id: "repo-meterlab",
      path: repo.repoDir,
      name: "meterlab",
      setupKind: "clone",
      origin: null,
      runsOn: null,
      delivery: "local-only",
      rigor: "standard",
    });
    db.close();
    const launched = await launchApp({
      withMockProvider: true,
      scenarios: [S.planCritique],
      userDataDir,
    });
    try {
      const { page, app } = launched;
      await resizeWindow(app, page, { width, height });
      await promptInput(page).click();
      await promptInput(page).fill(`${S.PLAN_CRITIQUE_MARKER} meterlab first paint`);
      await promptInput(page).press("Enter");
      const card = shownCard(page, S.PLAN_CRITIQUE_CARD_TITLE);
      await expect(card).toBeVisible({ timeout: 90_000 });
      if (state.press) {
        await cardReply(page).field.fill(state.press);
        await pressWindowKey(app, "2", ["meta"]);
        await expect(card).toHaveCount(0);
        if (state.name === "running") {
          const search = commandSearch(page);
          await pressWindowKey(app, "k", ["meta"]);
          await search.field.fill("meter");
          await search.dialog.locator('[role="option"][data-command-card]').first().click();
        }
        await expect(card).toBeVisible({ timeout: 90_000 });
      }
      const body = cardBody(page, S.PLAN_CRITIQUE_CARD_TITLE);
      if (state.until)
        await expect(body.getByText(state.until).first()).toBeVisible({ timeout: 90_000 });
      const shoot = async (name: string) => {
        for (const theme of ["dark", "light"] as const) {
          await themed(app, page, theme);
          await regionShot(shownEntry(page), `${OUT}/${name}${suffix}-${theme}.png`);
        }
        await themed(app, page);
      };
      await shoot(state.name);
      if (state.name === "revised" && words.PLAN_CRITIQUE_CLEAR_WORDS) {
        if (AFTER && !suffix)
          await heroShot(app, page, {
            region: shownEntry(page),
            name: "critique-outcome",
            dir: OUT,
          });
        await clickInBody(
          body
            .locator("[data-inf-plan-critique-block]")
            .getByText(
              (m as unknown as Record<string, () => string>).cardCritiqueInstead?.() ?? "",
            ),
        );
        await shoot("revised-open");
      }
    } finally {
      await launched.close();
    }
  });

test("every picture is taken, and this failure keeps them", () => {
  throw new Error("Pictures taken; failing on purpose so the run keeps them");
});
