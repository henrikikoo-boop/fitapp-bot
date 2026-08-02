-- Completa as circunferências bilaterais coletadas pelo wizard antropométrico.
-- A coluna calf_cm antiga permanece para compatibilidade com registros legados.

alter table public.measurements
  add column if not exists calf_left_cm numeric(5,1)
    check (calf_left_cm between 20 and 100),
  add column if not exists calf_right_cm numeric(5,1)
    check (calf_right_cm between 20 and 100);
