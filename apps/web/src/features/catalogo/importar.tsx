'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Download, FileUp, XCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/input';
import { Aviso } from '@/components/ui/misc';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { api, descargar } from '@/lib/api';

interface Resultado {
  confirmado: boolean;
  resumen: { total: number; crear: number; actualizar: number; errores: number; marcasNuevas: string[]; distribuidoresNuevos: string[] };
  resultados: { fila: number; codigo: string; accion: string; errores: string[] }[];
}

export function Importar({ abierto, onAbierto }: { abierto: boolean; onAbierto: (v: boolean) => void }) {
  const qc = useQueryClient();
  const [archivo, setArchivo] = useState<File | null>(null);
  const [crear, setCrear] = useState(true);
  const [res, setRes] = useState<Resultado | null>(null);
  const enviar = (confirmar: boolean) => {
    const fd = new FormData();
    fd.append('archivo', archivo!);
    return api<Resultado>(`/componentes/importar?confirmar=${confirmar}&crearFaltantes=${crear}`, { method: 'POST', form: fd });
  };
  const previa = useMutation({ mutationFn: () => enviar(false), onSuccess: setRes });
  const confirmar = useMutation({
    mutationFn: () => enviar(true),
    onSuccess: (r) => {
      toast.success(`Importación completada: ${r.resumen.crear} nuevos, ${r.resumen.actualizar} actualizados`);
      qc.invalidateQueries({ queryKey: ['componentes'] });
      onAbierto(false);
      setRes(null);
      setArchivo(null);
    },
  });
  return (
    <Dialog open={abierto} onOpenChange={onAbierto}>
      <DialogContent title="Importar componentes" description="Excel (.xlsx) o CSV. Primero se valida cada fila; nada se guarda hasta confirmar, y la importación es todo o nada." className="max-w-2xl">
        <div className="space-y-4 px-5 py-5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex flex-1 cursor-pointer items-center gap-3 rounded-lg border border-dashed p-4 hover:bg-subtle">
              <FileUp className="size-5 text-muted-foreground" />
              <span className="text-[13px]">{archivo ? archivo.name : 'Seleccionar archivo…'}</span>
              <input type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => { setArchivo(e.target.files?.[0] ?? null); setRes(null); }} />
            </label>
            <Button variant="ghost" onClick={() => descargar('/componentes/plantilla-importacion')}>
              <Download /> Plantilla
            </Button>
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <Checkbox checked={crear} onChange={(e) => setCrear(e.target.checked)} /> Crear marcas y distribuidores inexistentes
          </label>
          {res && (
            <>
              <div className="flex flex-wrap gap-2">
                <Badge>{res.resumen.total} filas</Badge>
                <Badge tone="success">{res.resumen.crear} nuevas</Badge>
                <Badge tone="info">{res.resumen.actualizar} a actualizar</Badge>
                {res.resumen.errores > 0 && <Badge tone="danger">{res.resumen.errores} con errores</Badge>}
              </div>
              {(res.resumen.marcasNuevas.length > 0 || res.resumen.distribuidoresNuevos.length > 0) && (
                <Aviso tono="info">Se crearán: {[...res.resumen.marcasNuevas, ...res.resumen.distribuidoresNuevos].join(', ')}</Aviso>
              )}
              <div className="max-h-64 overflow-y-auto rounded-lg border scrollbar-thin">
                <table className="w-full text-xs">
                  <tbody>
                    {res.resultados.map((r) => (
                      <tr key={r.fila} className="border-b last:border-0">
                        <td className="w-12 px-3 py-1.5 text-muted-foreground num">{r.fila}</td>
                        <td className="w-32 px-2 font-mono">{r.codigo}</td>
                        <td className="px-2 py-1.5">
                          {r.errores.length ? (
                            <span className="inline-flex items-start gap-1.5 text-destructive"><XCircle className="mt-px size-3.5 shrink-0" />{r.errores.join(' · ')}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-success"><CheckCircle2 className="size-3.5" />{r.accion === 'CREAR' ? 'Nuevo' : 'Actualizar'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button onClick={() => onAbierto(false)}>Cancelar</Button>
          {res && res.resumen.errores === 0 ? (
            <Button variant="primary" loading={confirmar.isPending} onClick={() => confirmar.mutate()}>
              Confirmar importación
            </Button>
          ) : (
            <Button variant="primary" disabled={!archivo} loading={previa.isPending} onClick={() => previa.mutate()}>
              Validar archivo
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
