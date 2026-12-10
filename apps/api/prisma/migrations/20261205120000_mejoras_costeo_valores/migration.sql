-- Mejoras del costeo (especificación «Mejoras y reingeniería del módulo de costeo, planillas y análisis
-- financiero»). Paso 1: solo valores de enumeración nuevos (se usan en la migración siguiente, en otra
-- transacción, porque PostgreSQL no permite usar un valor de enum en la misma transacción que lo crea).

-- Criterio de acreditabilidad del IVA del análisis: AUTOMATICO (100 % del IVA contenido) y PERSONALIZADO
-- (excepciones por rubro). PORCENTAJE_UNIFORME pasa a rotularse «Conservador». Los valores existentes se conservan.
ALTER TYPE "TratamientoCredito" ADD VALUE IF NOT EXISTS 'AUTOMATICO';
ALTER TYPE "TratamientoCredito" ADD VALUE IF NOT EXISTS 'PERSONALIZADO';
