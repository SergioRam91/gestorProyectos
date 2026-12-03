# Diagrama entidad-relación financiero

```mermaid
erDiagram
  PROYECTO ||--o{ PLANILLA_COSTO : "tiene"
  PROYECTO ||--o{ ANALISIS_FINANCIERO : "tiene escenarios"
  PROYECTO ||--o{ CONFIGURACION_FINANCIERA : "configuración del proyecto (historial)"
  PLANILLA_COSTO ||--o{ COSTO_ITEM : "ítems"
  COSTO_ITEM ||--o{ ITEM_COMPONENTE : "líneas con IVA incluido"
  COMPONENTE ||--o{ ITEM_COMPONENTE : "snapshot"
  PLANILLA_COSTO ||--o{ ANALISIS_FINANCIERO : "costo de referencia"
  ANALISIS_FINANCIERO ||--|| CONFIGURACION_FINANCIERA : "parámetros usados"
  ANALISIS_FINANCIERO ||--o{ ANALISIS_POLIZA : "pólizas (sin límite)"
  TIPO_POLIZA ||--o{ ANALISIS_POLIZA : "tipo"
  ANALISIS_FINANCIERO ||--o{ ANALISIS_CONCEPTO : "otros conceptos"
  ANALISIS_FINANCIERO ||--|{ ADMINISTRACION_FINANCIERA : "interna y externa"
  ANALISIS_FINANCIERO ||--o| RESULTADO_FINANCIERO : "resultado económico"
  ANALISIS_FINANCIERO ||--o| RESULTADO_FISCAL : "resultado fiscal"
  ANALISIS_FINANCIERO |o--o| ANALISIS_FINANCIERO : "versión anterior"
  PLANILLA_COSTO ||--o{ COSTO_ADMINISTRATIVO : "solo histórico (LEGACY_V1)"

  COMPONENTE {
    int id_componente PK
    enum rubro_costo "nuevo"
    enum condicion_iva "nuevo"
    decimal tasa_iva "nuevo"
    decimal porcentaje_credito_fiscal "nuevo, nulo = no configurado"
  }
  ITEM_COMPONENTE {
    int id_item_componente PK
    decimal costo_total "con IVA incluido"
    enum rubro_costo_snapshot
    decimal tasa_iva
    decimal porcentaje_credito_fiscal
    decimal base_imponible
    decimal iva_incluido
    decimal credito_fiscal
    decimal costo_economico
  }
  PLANILLA_COSTO {
    int id_planilla PK
    enum modelo_calculo "LEGACY_V1 | EJECUCION_V2"
    decimal costo_ejecucion "costo total del proyecto"
    decimal costo_grupo_componentes
    decimal costo_grupo_servicios
    decimal costo_grupo_otros
    decimal base_imponible
    decimal iva_incluido
    decimal credito_fiscal
    decimal iva_no_recuperable
    decimal costo_economico
  }
  ANALISIS_FINANCIERO {
    int id_analisis PK
    int id_proyecto FK
    int id_planilla_costo FK
    string codigo_analisis "AF-001"
    int version
    int id_version_anterior FK
    string nombre_escenario
    enum tipo_escenario
    enum modo_calculo "UTILIDAD_DESEADA | PRESUPUESTO_CLIENTE"
    enum criterio_utilidad
    decimal porcentaje_utilidad_deseada
    decimal utilidad_absoluta_deseada
    decimal presupuesto_cliente
    bool presupuesto_incluye_iva
    char moneda
    decimal tipo_cambio
    decimal precio_venta_bruto
    decimal precio_venta_neto
    decimal costo_total_proyecto
    decimal utilidad_calculada
    decimal margen_neto
    enum estado
    int revision
    int creado_por FK
  }
  CONFIGURACION_FINANCIERA {
    int id_configuracion PK
    int id_proyecto FK "nulo = predeterminada"
    int id_analisis FK "nulo salvo copia del análisis"
    decimal porcentaje_admin_interno
    string base_admin_interno "CHECK = PRECIO_VENTA_BRUTO"
    decimal porcentaje_admin_externo
    string base_admin_externo "CHECK = PRECIO_VENTA_NETO"
    decimal tasa_iva
    enum tratamiento_credito
    decimal porcentaje_credito_uniforme
    decimal porcentaje_retencion_iva
    enum base_retencion_iva
    decimal tasa_renta
    enum base_renta
    decimal ajuste_fiscal_renta
    decimal porcentaje_retencion_dncp
    enum base_retencion_dncp
    enum tratamiento_dncp
    date fecha_vigencia
  }
  TIPO_POLIZA {
    int id_tipo_poliza PK
    string codigo
    string nombre
    enum modalidad_sugerida
    decimal base_asegurada_sugerida
    decimal tarifa_sugerida
    enum estado
  }
  ANALISIS_POLIZA {
    int id_analisis_poliza PK
    int id_analisis FK
    int id_tipo_poliza FK
    enum modalidad_calculo
    string aseguradora
    decimal porcentaje_base_asegurada
    decimal tarifa_aseguradora
    decimal monto_asegurado
    char moneda_cobertura
    decimal costo_cotizado
    char moneda_cotizacion
    decimal tipo_cambio
    decimal costo_calculado "en moneda del análisis"
    date fecha_cotizacion
    date vigencia_hasta
  }
  PARAMETRO_FISCAL {
    int id_parametro PK
    string codigo
    string nombre
    decimal tasa
    string base_calculo
    date vigencia_desde
    date vigencia_hasta
    enum estado
  }
  ADMINISTRACION_FINANCIERA {
    int id_administracion PK
    int id_analisis FK
    enum tipo_administracion "INTERNA | EXTERNA"
    decimal porcentaje
    string base_calculo
    decimal base_utilizada
    decimal importe_calculado
  }
  RESULTADO_FINANCIERO {
    int id_resultado PK
    int id_analisis FK "único"
    decimal precio_venta_bruto
    decimal precio_venta_neto
    decimal costo_proyecto
    decimal costo_economico
    decimal costo_administrativo_interno
    decimal costo_administrativo_externo
    decimal costo_polizas
    decimal utilidad_antes_impuestos
    decimal impuestos_definitivos
    decimal utilidad_despues_impuestos
    decimal margen_neto
    decimal rentabilidad_sobre_costo
    decimal flujo_caja
    jsonb detalle "traza de fórmulas, flujo y advertencias"
  }
  RESULTADO_FISCAL {
    int id_resultado PK
    int id_analisis FK "único"
    decimal iva_debito
    decimal iva_credito
    decimal iva_neto
    decimal retencion_iva
    decimal base_imponible_renta
    decimal impuesto_renta
    decimal retencion_dncp
    decimal saldo_iva_a_favor
  }
```

Reglas de integridad principales: FK con índice en todas las relaciones nuevas; `CHECK` de bases de administración, porcentajes entre 0 y 100, importes no negativos; trigger de inmutabilidad para análisis no BORRADOR y su detalle; trigger de serie (una versión BORRADOR y una APROBADA por serie); `configuracion_financiera` predeterminada/proyecto solo inserción.
