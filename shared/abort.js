// Thrown through a table's script when it is called off (the table reset or
// was destroyed): every wait checks the run token and rejects with this.
export const ABORT = Symbol('abort');
