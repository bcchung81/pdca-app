export function redirect(to) { throw new Error(`redirect ${to}`); }
export function notFound() { throw new Error("notFound"); }
