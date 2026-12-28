-- Responder a un mensaje (cita) sobre una base ya creada.
-- Ejecutar una vez en SQL Editor. Es idempotente: si la columna ya existe, no
-- hace nada. No borra ni modifica ninguna fila.
alter table public.nx_messages
  add column if not exists reply_to uuid references public.nx_messages(id) on delete set null;

-- La lectura y la escritura ya quedan cubiertas por las políticas de
-- `nx_messages`: no hace falta abrir nada nuevo.
