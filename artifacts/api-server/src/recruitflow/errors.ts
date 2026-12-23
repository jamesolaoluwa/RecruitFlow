export class FlowError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function requireItem<T>(item: T | undefined, name: string): T {
  if (!item) throw new FlowError(404, `${name} not found in this workspace.`);
  return item;
}
