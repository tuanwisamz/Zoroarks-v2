/**
 * Files added on the home page wait here until a tool opens. They stay in this
 * tab's memory, so reloading the page forgets them.
 */
let waiting: File[] = [];

export const waitingFiles = () => waiting;

export function setWaitingFiles(files: File[]) {
  waiting = files;
}
