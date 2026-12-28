// Files that are git's own. They can name programs for git to run: with
// `fsmonitor = ./x.sh` in .git/config, the next `git status` runs x.sh. That
// command only looks, so nobody is asked about it. So the gate asks about the
// edit, in "Auto-accept edits" too.

/**
 * Whether a path leads to one of them: a .git, or anything in one. In a
 * worktree .git is a file, which says where the repository is. And any file
 * called HEAD, since a folder needs no .git to be a repository to git, only a
 * HEAD, objects/ and refs/. The Mac's file system does not tell .GIT from .git.
 */
export const isGitFile = (path: string): boolean => /(^|[\\/])(\.git([\\/]|$)|HEAD$)/i.test(path)
