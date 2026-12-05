// Processo «quente»: responde a vários pedidos (com id) até o pai desligar.
process.on("message", (req) => process.send({ id: req.id, ok: true, result: { pid: process.pid, op: req.op } }));
process.on("disconnect", () => process.exit(0));
