/** Git plumbing shared by the history extractor and the indexer entrypoint. */
import { execFileSync } from "node:child_process";

export function runGit(repoPath: string, args: string[]): string {
  return execFileSync("git", ["-C", repoPath, ...args], { encoding: "utf-8" });
}

export function getCommitSha(repoPath: string): string {
  return runGit(repoPath, ["rev-parse", "HEAD"]).trim();
}

export interface FileHistory {
  commitsTotal: number;
  commits12mo: number;
  lastCommitDays: number | null;
  authors: Set<string>;
}

/**
 * Single pass over `git log --name-only` aggregated per current path.
 *
 * Note: this does not follow renames across history (that would require a
 * per-file `git log --follow`, which does not scale to a 200k-LOC repo
 * within the time budget). Commit counts for renamed files are therefore a
 * lower bound on true history. This is a known v1 limitation.
 */
export function collectHistory(repoPath: string, now: Date = new Date()): Map<string, FileHistory> {
  const SEP = "\x00";
  const output = runGit(repoPath, ["log", "--pretty=format:%x00%H|%aI|%an", "--name-only"]);

  const history = new Map<string, FileHistory>();
  let currentDate: Date | null = null;
  let currentAuthor: string | null = null;

  for (const line of output.split("\n")) {
    if (line.startsWith(SEP)) {
      const body = line.slice(SEP.length);
      const firstBar = body.indexOf("|");
      const secondBar = body.indexOf("|", firstBar + 1);
      const dateStr = body.slice(firstBar + 1, secondBar);
      const author = body.slice(secondBar + 1);
      currentDate = new Date(dateStr);
      currentAuthor = author || null;
      continue;
    }
    const path = line.trim();
    if (!path || currentDate === null) continue;

    let fh = history.get(path);
    if (!fh) {
      fh = { commitsTotal: 0, commits12mo: 0, lastCommitDays: null, authors: new Set() };
      history.set(path, fh);
    }
    fh.commitsTotal += 1;
    if (currentAuthor) fh.authors.add(currentAuthor);

    const ageDays = Math.floor((now.getTime() - currentDate.getTime()) / 86_400_000);
    if (fh.lastCommitDays === null || ageDays < fh.lastCommitDays) {
      fh.lastCommitDays = ageDays;
    }
    if (ageDays <= 365) {
      fh.commits12mo += 1;
    }
  }

  return history;
}
