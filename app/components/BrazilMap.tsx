"use client";

import React, { useState, useRef } from "react";

interface EstadoData {
  uf: string;
  totalOcorrencias: number;
  nichos: Array<{
    nicho: string;
    ocorrencias: number;
    precoMedio: number;
    ticketTotal: number;
    tendencia: "alta" | "estavel" | "queda";
    exemplos: string[];
  }>;
}

interface BrazilMapProps {
  data: EstadoData[];
  onEstadoClick: (uf: string) => void;
  selectedEstado: string | null;
}

// Simplified SVG paths for Brazilian states — viewBox "0 0 760 820"
// Approximate but recognizable state boundaries
const ESTADOS_SVG: Array<{ uf: string; nome: string; regiao: string; path: string; labelX: number; labelY: number }> = [
  {
    "uf": "AC",
    "nome": "Acre",
    "regiao": "N",
    "path": "M131.1,310.1L134.5,311.6L127.4,318.3L108.8,325.8L104.9,331.4L73.9,330.7L61.4,332.2L62.4,303.0L50.6,313.0L32.9,313.6L31.0,305.0L14.1,302.7L19.0,296.2L12.8,285.3L8.1,283L5.3,272.3L0,268.6L3.2,260.2L24.1,269.6L66.0,279.2L94.9,294.5Z",
    "labelX": 64,
    "labelY": 300
  },
  {
    "uf": "AL",
    "nome": "Alagoas",
    "regiao": "NE",
    "path": "M709.7,293.4L687.0,322.8L673.1,311.7L657.6,304.6L653.3,301.1L662.0,292.4L676.8,302.1L683.1,301.4L691.9,294.2ZM707.1,297.8L707.1,297.8L707.1,297.8Z",
    "labelX": 682,
    "labelY": 305
  },
  {
    "uf": "AM",
    "nome": "Amazonas",
    "regiao": "N",
    "path": "M193.9,89.4L206.1,94.4L204.3,100.8L210.8,112.0L211.4,128.5L215.5,135.9L209.6,143.7L226.2,156.3L228.9,141.9L235.6,139.0L245.8,145.9L254.8,125.1L275.7,125.1L276.1,136.1L284.2,148.6L292.8,155.5L321.1,169.6L321.3,174.8L287.3,248.4L284.1,256.4L289.6,264.7L285.1,273.6L286.8,278.2L282.9,291.4L226.6,291.3L216.7,291.4L212.4,283.9L203.1,276.1L189.3,276.0L183.4,282.7L179.8,294.0L167.8,294.8L161.5,303.3L159.6,299.8L150.9,305.4L138.4,302.6L131.1,310.1L94.9,294.5L66.0,279.2L24.1,269.6L3.2,260.2L6.1,253.7L14.0,250.3L13.3,242.4L18.6,233.4L20.0,224.4L40.8,211.7L55.5,210.1L58.9,206.0L73.9,207.0L83.7,150.8L79.8,139.1L71.7,133.3L71.9,119.6L88.9,118.0L85.1,109.8L75.6,110.0L75.6,98.4L106.4,98.2L120.5,88.8L125.8,98.2L126.0,108.5L130.2,107.4L140.0,116.1L153.4,111.4L156.0,117.3L167.6,105.8L175.1,104.4L181.3,94.6Z",
    "labelX": 170,
    "labelY": 207
  },
  {
    "uf": "AP",
    "nome": "Amapá",
    "regiao": "N",
    "path": "M436.6,117.0L416.1,132.0L400.6,151.6L394.1,149.1L391.9,140.4L384.7,132.4L380.3,122.9L381.5,117.4L373.6,105.4L351.6,97.4L349.2,85.4L361.7,90.0L369.8,87.6L383.7,90.4L389.6,86.3L409.9,49.1L418.6,58.7L418.4,67.8L425.4,90.8L429.9,89.6L433.9,96.9L439.7,98.7L439.4,111.7Z",
    "labelX": 402,
    "labelY": 103
  },
  {
    "uf": "BA",
    "nome": "Bahia",
    "regiao": "NE",
    "path": "M653.3,301.1L657.6,304.6L662.4,319.7L661.0,326.4L653.7,326.8L658.2,339.7L669.6,340.4L657.5,361.6L651.3,368.6L640.0,374.9L641.4,378.0L638.1,400.4L640.7,420.7L636.0,447.3L636.8,458.4L627.1,471.1L617.0,464.0L610.1,452.7L612.1,443.0L623.7,428.3L608.3,419.9L596.7,421.3L588.1,409.1L582.7,410.7L563.0,400.6L550.1,400.7L551.9,394.7L537.8,394.7L527.9,402.5L511.9,410.1L510.7,404.8L513.1,395.0L506.5,387.3L506.4,369.8L509.3,368.0L504.2,351.3L506.7,343.7L500.1,337.8L507.5,325.6L516.5,316.5L518.6,315.6L525.1,328.9L530.9,330.8L537.2,325.3L544.9,325.5L553.6,315.0L550.7,305.2L557.4,300.0L569.5,306.5L580.4,300.3L587.5,299.5L596.2,289.6L600.7,289.6L608.9,298.0L606.9,303.5L614.5,302.0L616.1,296.5L632.3,286.4L647.2,291.9ZM628.8,466.1L628.8,466.1L628.8,466.1Z",
    "labelX": 590,
    "labelY": 360
  },
  {
    "uf": "CE",
    "nome": "Ceará",
    "regiao": "NE",
    "path": "M620.7,181.7L649.1,197.8L655.5,205.7L671.3,218.3L664.2,220.0L659.4,230.6L647.3,246.3L643.6,256.5L647.8,263.5L644.5,269.6L637.7,273.9L627.2,263.8L611.0,265.4L612.4,253.2L605.5,243.9L604.1,224.5L598.7,220.2L600.7,204.0L595.0,191.5L596.9,183.3ZM620.7,181.7L620.7,181.7L620.7,181.7Z",
    "labelX": 628,
    "labelY": 223
  },
  {
    "uf": "ES",
    "nome": "Espírito Santo",
    "regiao": "SE",
    "path": "M607.8,519.5L603.6,528.5L589.3,524.6L586.8,518.0L589,507.1L595.3,507.1L604.5,489.7L598.5,479.8L604.3,480.1L601.1,468.2L611.4,462.3L617.0,464.0L627.1,471.1L626.7,489.6L618.7,501.8L612.4,515.8ZM611.4,515.9L611.4,515.9L611.4,515.9ZM611.3,516.4L611.3,516.4L611.3,516.4ZM612.4,515.8L612.4,515.8L612.4,515.8ZM607.8,519.5L607.8,519.5L607.8,519.5Z",
    "labelX": 609,
    "labelY": 495
  },
  {
    "uf": "GO",
    "nome": "Goiás",
    "regiao": "CO",
    "path": "M509.3,368.0L506.4,369.8L506.5,387.3L513.1,395.0L510.7,404.8L502.2,401.6L502.2,408.2L494.6,408.2L496.3,424.0L487.5,426.9L485.5,416.7L471.2,416.7L469.7,427.2L487.5,427.1L485.0,436.5L490.7,445.4L483.3,452.7L488.3,457.1L487.9,465.5L475.5,474.0L469.7,470.8L457.7,470.3L449.6,476.8L447.5,473.9L432.6,477.9L421.2,492.7L393.5,477.7L385.0,476.7L387.9,471.1L382.1,465.2L378.9,457.1L383.2,442.5L397.1,424.1L403.7,423.0L408.1,410.6L417.3,406.9L423.1,389.7L422.4,383.3L428.9,366.9L432.9,366.5L449.8,374.7L454.4,365.6L463.8,370.7L463.9,375.1L472.2,372.4L480.7,378.3L497.7,369.0Z",
    "labelX": 445,
    "labelY": 428
  },
  {
    "uf": "MA",
    "nome": "Maranhão",
    "regiao": "NE",
    "path": "M492.5,294.8L495.0,287.2L502.5,280.3L500.3,274.6L492.3,277.6L479.5,261.1L483.1,258.4L486.2,244.7L483.0,229.9L465.3,224.9L461.0,227.8L480.7,214.2L491.5,200.4L503.8,176.1L509.5,151.8L514.8,152.8L519.5,154.0L519.5,154.2L520.2,155.6L527.8,155.5L527.7,155.4L527.9,156.7L528.4,156.7L528.4,156.4L536.7,163.3L542.0,175.6L555.0,170.4L570.9,176.6L587.9,180.0L588.2,184.1L580.7,192.7L575.6,192.9L566.4,207.3L569.9,225.0L564.8,232.4L565.3,241.6L569.3,245.9L566.2,253.6L545.9,254.5L535.4,265.4L521.1,270.8L515.7,287.8L511.5,293.7L515.1,302.8L512.4,318.4L505.4,317.0L501.6,305.4ZM533.1,162.8L533.1,162.8L533.1,162.8ZM537.5,165.0L537.5,165.0L537.5,165.0ZM516.0,155.0L516.0,155.0L516.0,155.0ZM513.4,151.4L513.4,151.4L513.4,151.4ZM514.6,153.8L514.6,153.8L514.6,153.8ZM535.3,163.1L535.3,163.1L535.3,163.1ZM522.5,160.8L522.5,160.8L522.5,160.8ZM533.3,159.6L533.3,159.6L533.3,159.6ZM527.3,158.1L527.3,158.1L527.3,158.1ZM514.6,152.7L514.6,152.7L514.6,152.7ZM519.1,154.3L519.1,154.3L519.1,154.3ZM515.1,154.2L515.1,154.2L515.1,154.2ZM532.7,163.2L532.7,163.2L532.7,163.2ZM522.9,156.1L522.9,156.1L522.9,156.1ZM513.1,152.5L513.1,152.5L513.1,152.5ZM518.8,154.4L518.8,154.4L518.8,154.4ZM522.5,158.5L522.5,158.5L522.5,158.5ZM530.2,154.4L530.2,154.4L530.2,154.4ZM531.0,154.4L531.0,154.4L531.0,154.4ZM531.3,154.1L531.3,154.1L531.3,154.1ZM517.3,153.6L518.0,153.8L517.3,153.6ZM517.6,153.6L517.6,153.6L517.6,153.6ZM533.3,157.8L533.3,157.8L533.3,157.8ZM533.8,157.8L533.8,157.8L533.8,157.8ZM517.1,151.7L517.1,151.7L517.1,151.7ZM519.8,151.7L519.8,151.7L519.8,151.7ZM536.8,162.5L536.8,162.5L536.8,162.5ZM534.6,158.4L534.6,158.4L534.6,158.4ZM515.1,150.5L515.1,150.5L515.1,150.5ZM515.1,151.6L515.1,151.6L515.1,151.6ZM519.5,154.2L519.5,154.0L519.5,154.2ZM528.0,155.8L528.0,155.8L528.0,155.8ZM527.9,156.7L528.4,156.7L527.9,156.7ZM529.0,155.3L529.0,155.3L529.0,155.3ZM534.2,160.8L534.2,160.8L534.2,160.8ZM517.3,153.6L517.3,153.6L517.3,153.6ZM539.4,167.8L539.4,167.8L539.4,167.8ZM539.2,168.4L539.2,168.4L539.2,168.4ZM522.4,155.4L522.4,155.4L522.4,155.4ZM528.4,156.4L528.4,156.4L528.4,156.4ZM534.7,160.3L534.7,160.3L534.7,160.3ZM539.8,166.9L539.8,166.9L539.8,166.9ZM536.6,163.0L536.6,163.0L536.6,163.0ZM528.0,156.0L528.0,156.0L528.0,156.0ZM520.2,155.6L520.2,155.6L520.2,155.6ZM528.8,154.1L528.8,154.1L528.8,154.1ZM515.2,152.7L515.2,152.7L515.2,152.7ZM529.6,155.5L529.6,155.5L529.6,155.5ZM536.7,163.3L536.7,163.3L536.7,163.3ZM518.2,154.0L518.2,154.0L518.2,154.0ZM532.8,158.4L532.8,158.4L532.8,158.4ZM519.5,152.9L519.5,152.9L519.5,152.9ZM570.9,176.6L570.9,176.6L570.9,176.6ZM547.8,173.7L547.8,173.7L547.8,173.7ZM536.8,162.5L536.8,162.5L536.8,162.5ZM518.0,153.8L518.0,153.8L518.0,153.8ZM517.7,154.8L517.7,154.8L517.7,154.8ZM517.9,152.7L517.9,152.7L517.9,152.7ZM547.8,173.7L547.8,173.7L547.8,173.7ZM527.1,156.7L527.1,156.7L527.1,156.7ZM533.8,158.6L533.8,158.6L533.8,158.6ZM531.9,154.4L531.9,154.4L531.9,154.4ZM529.0,155.3L529.0,155.3L529.0,155.3ZM527.2,157.1L527.2,157.1L527.2,157.1ZM539.6,168.9L539.6,168.9L539.6,168.9ZM514.8,152.8L514.8,152.8L514.8,152.8ZM492.5,294.8L492.5,294.8L492.5,294.8ZM527.8,155.5L527.8,155.5L527.8,155.5ZM527.7,155.4L527.7,155.4L527.7,155.4ZM519.5,152.9L519.5,152.9L519.5,152.9ZM534.1,159.0L534.1,159.0L534.1,159.0ZM515.7,151.6L515.7,151.6L515.7,151.6Z",
    "labelX": 525,
    "labelY": 223
  },
  {
    "uf": "MG",
    "nome": "Minas Gerais",
    "regiao": "SE",
    "path": "M617.0,464.0L611.4,462.3L601.1,468.2L604.3,480.1L598.5,479.8L604.5,489.7L595.3,507.1L589,507.1L586.8,518.0L577.8,535.1L564.9,544.1L552.0,543.5L533.2,550.2L515.7,558.9L505.1,560.1L499.2,550.4L498.8,539.0L502.3,533.5L492.9,530.9L488.7,520.3L491.3,515.6L484.6,502.4L456.7,506.3L451.1,502.3L429.7,498.8L420.0,504.7L421.2,492.7L432.6,477.9L447.5,473.9L449.6,476.8L457.7,470.3L469.7,470.8L475.5,474.0L487.9,465.5L488.3,457.1L483.3,452.7L490.7,445.4L485.0,436.5L487.5,427.1L487.5,426.9L496.3,424.0L494.6,408.2L502.2,408.2L502.2,401.6L510.7,404.8L511.9,410.1L527.9,402.5L537.8,394.7L551.9,394.7L550.1,400.7L563.0,400.6L582.7,410.7L588.1,409.1L596.7,421.3L608.3,419.9L623.7,428.3L612.1,443.0L610.1,452.7Z",
    "labelX": 536,
    "labelY": 474
  },
  {
    "uf": "MS",
    "nome": "Mato Grosso do Sul",
    "regiao": "CO",
    "path": "M367.5,462.9L382.1,465.2L387.9,471.1L385.0,476.7L393.5,477.7L421.2,492.7L420.0,504.7L413.6,510.1L404.2,525.1L403.0,531.5L392.8,546.5L381.5,554.5L373.7,559.7L359.9,583.3L352.9,578.2L338.8,580.3L335.5,554.6L331.3,547.8L321.3,543.8L313.2,548.2L292.2,544.0L295.4,522.2L289.0,506.5L294.6,502.5L289.7,498.4L296.0,484.3L300.2,469.0L296.6,456.0L302.2,462.0L308.2,460.2L315.2,451.2L327.8,448.5L344.6,457.7L354.5,454.2L363.6,457.1L371.0,450.1ZM367.5,462.9L367.5,462.9L367.5,462.9Z",
    "labelX": 350,
    "labelY": 509
  },
  {
    "uf": "MT",
    "nome": "Mato Grosso",
    "regiao": "CO",
    "path": "M248.9,375.2L254.3,362.3L259.6,357.2L253.5,343.0L255.9,334.4L247.1,332.0L227.2,331.9L228.8,321.4L226.3,316.5L228.5,306.7L226.6,291.3L282.9,291.4L286.8,278.2L285.1,273.6L289.6,264.7L298.6,280.5L299.5,290.5L316.3,301.8L381.0,307.0L434.2,310.6L427.3,325.9L424.7,340.6L428.9,366.9L422.4,383.3L423.1,389.7L417.3,406.9L408.1,410.6L403.7,423.0L397.1,424.1L383.2,442.5L378.9,457.1L382.1,465.2L367.5,462.9L367.5,462.9L371.0,450.1L363.6,457.1L354.5,454.2L344.6,457.7L327.8,448.5L315.2,451.2L308.2,460.2L302.2,462.0L296.6,456.0L284.8,448.8L284.2,432.3L252.4,431.2L251.2,416.2L245.2,409.3L251.0,409.0L247.2,394.3L248.4,387.9L242.6,382.6ZM248.9,375.2L248.9,375.2L248.9,375.2Z",
    "labelX": 330,
    "labelY": 369
  },
  {
    "uf": "PA",
    "nome": "Pará",
    "regiao": "N",
    "path": "M494.0,143.3L499.1,147.7L507.7,146.1L509.5,151.8L503.8,176.1L491.5,200.4L480.7,214.2L461.0,227.8L472.3,232.4L462.9,251.5L452.7,256.8L449.7,267.3L453.6,272.7L451.4,283.6L437.4,300.8L434.2,310.6L381.0,307.0L316.3,301.8L299.5,290.5L298.6,280.5L289.6,264.7L284.1,256.4L287.3,248.4L321.3,174.8L321.1,169.6L292.8,155.5L284.2,148.6L276.1,136.1L275.7,125.1L275.7,107.4L283.0,106.7L286.0,100.8L300.9,98.4L308.2,92.8L314.0,96.0L330.4,95.3L326.1,88.4L329.8,83.6L349.2,85.4L351.6,97.4L373.6,105.4L381.5,117.4L380.3,122.9L384.7,132.4L391.9,140.4L394.1,149.1L400.6,151.6L416.1,132.0L436.6,117.0L437.2,123.7L444.2,123.2L458.1,134.1L467.3,134.6L466.2,139.0ZM504.1,147.3L504.1,147.3L504.1,147.3ZM510.0,149.4L510.0,149.4L510.0,149.4ZM492.5,142.6L492.5,142.6L492.5,142.6ZM504.5,148.1L504.5,148.1L504.5,148.1ZM477.7,142.0L477.7,142.0L477.7,142.0ZM503.3,148.3L503.3,148.3L503.3,148.3ZM505.4,147.2L505.4,147.2L505.4,147.2ZM500.3,145.1L500.3,145.1L500.3,145.1ZM500.3,145.6L500.3,145.6L500.3,145.6ZM492.5,143.0L492.5,143.0L492.5,143.0ZM502.8,147.5L502.8,147.5L502.8,147.5ZM507.6,147.1L507.6,147.1L507.6,147.1ZM494.0,143.3L494.0,143.3L494.0,143.3ZM492.7,143L492.7,143L492.7,143ZM506.5,146.9L506.5,146.9L506.5,146.9Z",
    "labelX": 382,
    "labelY": 203
  },
  {
    "uf": "PB",
    "nome": "Paraíba",
    "regiao": "NE",
    "path": "M713.0,248.7L715.5,268.2L708.0,265.0L694.2,273.1L686.4,273.2L676.1,282.2L669.4,276.1L676.2,267.0L671.6,263.2L656.2,273.4L644.5,269.6L647.8,263.5L643.6,256.5L647.3,246.3L652.3,249.0L671.2,240.3L667.0,252.8L678.9,253.2L683.0,257.0L685.0,246.3L709.8,249.9ZM715.0,257.8L715.0,257.8L715.0,257.8Z",
    "labelX": 679,
    "labelY": 260
  },
  {
    "uf": "PE",
    "nome": "Pernambuco",
    "regiao": "NE",
    "path": "M715.5,268.2L715.4,276.7L709.7,293.4L691.9,294.2L683.1,301.4L676.8,302.1L662.0,292.4L653.3,301.1L647.2,291.9L632.3,286.4L616.1,296.5L614.5,302.0L606.9,303.5L608.9,298.0L600.7,289.6L596.2,289.6L609.5,279.1L611.0,265.4L627.2,263.8L637.7,273.9L644.5,269.6L656.2,273.4L671.6,263.2L676.2,267.0L669.4,276.1L676.1,282.2L686.4,273.2L694.2,273.1L708.0,265.0ZM760,200.1L760,200.1L760,200.1ZM760,200.1L760,200.1L760,200.1Z",
    "labelX": 658,
    "labelY": 283
  },
  {
    "uf": "PI",
    "nome": "Piauí",
    "regiao": "NE",
    "path": "M596.9,183.3L595.0,191.5L600.7,204.0L598.7,220.2L604.1,224.5L605.5,243.9L612.4,253.2L611.0,265.4L609.5,279.1L596.2,289.6L587.5,299.5L580.4,300.3L569.5,306.5L557.4,300.0L550.7,305.2L553.6,315.0L544.9,325.5L537.2,325.3L530.9,330.8L525.1,328.9L518.6,315.6L516.5,316.5L512.4,318.4L515.1,302.8L511.5,293.7L515.7,287.8L521.1,270.8L535.4,265.4L545.9,254.5L566.2,253.6L569.3,245.9L565.3,241.6L564.8,232.4L569.9,225.0L566.4,207.3L575.6,192.9L580.7,192.7L588.2,184.1L587.9,180.0Z",
    "labelX": 567,
    "labelY": 265
  },
  {
    "uf": "PR",
    "nome": "Paraná",
    "regiao": "S",
    "path": "M473.0,608.3L464.0,621.8L453.1,622.5L446.4,627.1L438.1,622.6L416.2,628.3L415.6,635.1L401.5,633.8L389.3,629.5L371.7,627.4L367.1,614.6L354.3,614.0L360.5,589.1L359.9,583.3L373.7,559.7L381.5,554.5L399.4,552.5L415.2,555.4L425.3,561.1L439.0,560.6L445.8,570.7L445.5,578.7L452.9,588.8L450.9,595.3L463.6,595.4L463.9,602.4L470.2,601.6Z",
    "labelX": 409,
    "labelY": 595
  },
  {
    "uf": "RJ",
    "nome": "Rio de Janeiro",
    "regiao": "SE",
    "path": "M538.6,567.8L534.7,569.3L533.5,561.7L545.0,555.6L533.2,550.2L552.0,543.5L564.9,544.1L577.8,535.1L586.8,518.0L589.3,524.6L603.6,528.5L603.2,541.7L590.2,548.2L586.6,557.6L583.1,561.1L565.3,561.7L561.9,559.3L563.0,559.9L537.0,563.3ZM559.6,561.9L559.6,561.9L559.6,561.9ZM543.7,563.8L543.7,563.8L543.7,563.8ZM551.1,563.2L551.1,563.2L551.1,563.2ZM562.9,557.7L562.9,557.7L562.9,557.7ZM549.5,560.8L549.5,560.8L549.5,560.8ZM561.9,559.3L561.9,559.3L561.9,559.3ZM549.2,562.2L549.2,562.2L549.2,562.2ZM537.3,566.1L537.3,566.1L537.3,566.1ZM547.1,562.0L547.1,562.0L547.1,562.0ZM535.4,565.3L535.4,565.3L535.4,565.3ZM590.0,550.3L590.0,550.3L590.0,550.3ZM538.6,567.8L538.6,567.8L538.6,567.8ZM564.2,557.2L564.2,557.2L564.2,557.2ZM564.2,557.2L564.2,557.2L564.2,557.2ZM563.0,559.9L563.0,559.9L563.0,559.9ZM536.2,563.5L536.2,563.5L536.2,563.5ZM550.5,561.0L550.5,561.0L550.5,561.0ZM590.2,550.2L590.2,550.2L590.2,550.2ZM537.3,566.1L537.3,566.1L537.3,566.1ZM537.4,565.7L537.4,565.7L537.4,565.7ZM549.6,561.7L549.6,561.7L549.6,561.7ZM536.3,566.6L536.3,566.6L536.3,566.6ZM586.6,557.6L586.6,557.6L586.6,557.6ZM545.6,562.7L545.6,562.7L545.6,562.7ZM549.5,560.8L549.5,560.8L549.5,560.8ZM556.8,563.3L556.8,563.3L556.8,563.3ZM563.5,563.2L563.5,563.2L563.5,563.2ZM536.3,566.6L536.3,566.6L536.3,566.6ZM549.0,562.5L549.0,562.5L549.0,562.5ZM535.3,566.3L535.3,566.3L535.3,566.3ZM548.8,562.1L548.8,562.1L548.8,562.1ZM562.4,562.8L562.4,562.8L562.4,562.8ZM535.7,564.0L535.7,564.0L535.7,564.0ZM548.8,562.5L548.8,562.5L548.8,562.5ZM550.5,561.0L550.5,561.0L550.5,561.0ZM535.6,564.2L535.6,564.2L535.6,564.2Z",
    "labelX": 573,
    "labelY": 546
  },
  {
    "uf": "RN",
    "nome": "Rio Grande do Norte",
    "regiao": "NE",
    "path": "M713.0,248.7L709.8,249.9L685.0,246.3L683.0,257.0L678.9,253.2L667.0,252.8L671.2,240.3L652.3,249.0L647.3,246.3L659.4,230.6L664.2,220.0L671.3,218.3L681.6,223.1L695.1,222.2L703.5,224.3L707.7,230.2Z",
    "labelX": 682,
    "labelY": 237
  },
  {
    "uf": "RO",
    "nome": "Rondônia",
    "regiao": "N",
    "path": "M137.5,311.3L134.5,311.6L131.1,310.1L138.4,302.6L150.9,305.4L159.6,299.8L161.5,303.3L167.8,294.8L179.8,294.0L183.4,282.7L189.3,276.0L203.1,276.1L212.4,283.9L216.7,291.4L226.6,291.3L228.5,306.7L226.3,316.5L228.8,321.4L227.2,331.9L247.1,332.0L255.9,334.4L253.5,343.0L259.6,357.2L254.3,362.3L248.9,375.2L248.9,375.2L242.6,382.6L237.5,378.9L221.9,379.8L215.7,371.7L204.4,369.4L199.5,363.6L186.3,358.8L174.8,359.1L159.4,345.5L159.5,331.9L156.3,322.5L158.8,311.1L149.2,309.0ZM137.5,311.3L137.5,311.3L137.5,311.3Z",
    "labelX": 203,
    "labelY": 330
  },
  {
    "uf": "RR",
    "nome": "Roraima",
    "regiao": "N",
    "path": "M275.7,107.4L275.7,125.1L254.8,125.1L245.8,145.9L235.6,139.0L228.9,141.9L226.2,156.3L209.6,143.7L215.5,135.9L211.4,128.5L210.8,112.0L204.3,100.8L206.1,94.4L193.9,89.4L193.2,85.3L181.4,84.2L178.1,72.6L179.0,64.8L167.6,53.5L179.3,54.3L183.1,58.8L196.9,57.6L201.0,63.8L204.9,56.5L227.0,52.0L237.3,47.2L244.8,39.2L242.8,34.2L255.6,36.8L252.5,47.3L261.4,49.9L264.2,57.3L257.9,64.7L255.7,80.8L260.3,88.0L260.2,96.0Z",
    "labelX": 230,
    "labelY": 92
  },
  {
    "uf": "RS",
    "nome": "Rio Grande do Sul",
    "regiao": "S",
    "path": "M400.9,738.6L396.1,755.6L387.2,776.0L376.6,785.7L375.6,772.8L380.6,766.0L388.0,766.4L390.4,750.9L382.1,762.0L371.7,756.0L369.8,749.5L354.5,736.1L342.5,731.9L336.4,722.9L328.4,728.1L328.2,721.8L313.9,707.3L306.6,711.1L298.7,708.8L304.0,705.2L321.1,685.6L332.6,668.6L361.8,648.2L368.2,646.2L382.1,644.8L412.9,655.5L428.0,671.9L440.9,672.6L439.1,685.5L438.9,686.5L436.6,688.8L443.6,690.9L432.6,714.8L424.2,728.7L400.4,750.8L400.6,743.8L411.6,738.0L424.5,722.5L425.4,712.5L418.1,710.5L417.1,710.7L417.4,715.1L414.6,721.0L408.5,732.0ZM414.6,721.0L414.6,721.0L414.6,721.0ZM436.6,688.8L436.6,688.8L436.6,688.8ZM417.4,715.1L417.4,715.1L417.4,715.1ZM439.1,685.5L439.1,685.5L439.1,685.5ZM414.6,706.2L414.6,706.2L414.6,706.2ZM399.9,743.5L399.9,743.5L399.9,743.5ZM375.8,772.3L375.8,772.3L375.8,772.3ZM438.9,686.5L438.9,686.5L438.9,686.5ZM411.6,738.0L411.6,738.0L411.6,738.0ZM417.1,710.7L417.1,710.7L417.1,710.7ZM418.1,710.5L418.1,710.5L418.1,710.5ZM400.9,738.6L400.9,738.6L400.9,738.6ZM416.5,710.1L416.5,710.1L416.5,710.1Z",
    "labelX": 378,
    "labelY": 699
  },
  {
    "uf": "SC",
    "nome": "Santa Catarina",
    "regiao": "S",
    "path": "M371.7,627.4L389.3,629.5L401.5,633.8L415.6,635.1L416.2,628.3L438.1,622.6L446.4,627.1L453.1,622.5L464.0,621.8L462.3,635.9L465.0,648.8L464.4,661.0L460.0,675.9L443.6,690.9L436.6,688.8L436.6,688.8L438.9,686.5L438.9,686.5L439.1,685.5L439.1,685.5L440.9,672.6L428.0,671.9L412.9,655.5L382.1,644.8L368.2,646.2ZM467.3,650.7L467.3,650.7L467.3,650.7ZM464.5,652.5L464.5,652.5L464.5,652.5Z",
    "labelX": 429,
    "labelY": 648
  },
  {
    "uf": "SE",
    "nome": "Sergipe",
    "regiao": "NE",
    "path": "M687.0,322.8L677.0,329.0L669.6,340.4L658.2,339.7L653.7,326.8L661.0,326.4L662.4,319.7L657.6,304.6L673.1,311.7Z",
    "labelX": 668,
    "labelY": 324
  },
  {
    "uf": "SP",
    "nome": "São Paulo",
    "regiao": "SE",
    "path": "M473.0,608.3L470.2,601.6L463.9,602.4L463.6,595.4L450.9,595.3L452.9,588.8L445.5,578.7L445.8,570.7L439.0,560.6L425.3,561.1L415.2,555.4L399.4,552.5L381.5,554.5L392.8,546.5L403.0,531.5L404.2,525.1L413.6,510.1L420.0,504.7L429.7,498.8L451.1,502.3L456.7,506.3L484.6,502.4L491.3,515.6L488.7,520.3L492.9,530.9L502.3,533.5L498.8,539.0L499.2,550.4L505.1,560.1L515.7,558.9L533.2,550.2L545.0,555.6L533.5,561.7L534.7,569.3L513.2,577.3L500.3,583.7L481.8,597.8ZM523.8,580.3L523.8,580.3L523.8,580.3ZM528.2,572.7L528.2,572.7L528.2,572.7ZM527.1,578.0L527.1,578.0L527.1,578.0ZM526.7,573.3L526.7,573.3L526.7,573.3ZM529.3,577.0L529.3,577.0L529.3,577.0ZM515.4,579.3L515.4,579.3L515.4,579.3ZM524.3,573.9L524.3,573.9L524.3,573.9ZM529.3,577.0L529.3,577.0L529.3,577.0ZM516.4,578.0L516.4,578.0L516.4,578.0ZM520.1,578.9L520.1,578.9L520.1,578.9ZM494.8,589.8L494.8,589.8L494.8,589.8ZM494.8,589.4L494.8,589.4L494.8,589.4ZM529.1,572.9L529.1,572.9L529.1,572.9ZM532.4,570.0L532.4,570.0L532.4,570.0ZM530.6,569.7L530.6,569.7L530.6,569.7ZM493.5,589.4L493.5,589.4L493.5,589.4ZM476.4,605.4L476.4,605.4L476.4,605.4ZM525.5,578.2L525.5,578.2L525.5,578.2ZM523.8,580.3L523.8,580.3L523.8,580.3ZM516.6,577.8L516.6,577.8L516.6,577.8ZM524.6,579.0L524.6,579.0L524.6,579.0ZM524.2,580.4L524.2,580.4L524.2,580.4ZM526.8,578.6L526.8,578.6L526.8,578.6ZM517.4,578.0L517.4,578.0L517.4,578.0Z",
    "labelX": 461,
    "labelY": 547
  },
  {
    "uf": "TO",
    "nome": "Tocantins",
    "regiao": "N",
    "path": "M492.5,294.8L501.6,305.4L505.4,317.0L512.4,318.4L516.5,316.5L507.5,325.6L500.1,337.8L506.7,343.7L504.2,351.3L509.3,368.0L497.7,369.0L480.7,378.3L472.2,372.4L463.9,375.1L463.8,370.7L454.4,365.6L449.8,374.7L432.9,366.5L428.9,366.9L424.7,340.6L427.3,325.9L434.2,310.6L437.4,300.8L451.4,283.6L453.6,272.7L449.7,267.3L452.7,256.8L462.9,251.5L472.3,232.4L461.0,227.8L465.3,224.9L483.0,229.9L486.2,244.7L483.1,258.4L479.5,261.1L492.3,277.6L500.3,274.6L502.5,280.3L495.0,287.2L492.5,294.8Z",
    "labelX": 469,
    "labelY": 317
  },
  {
    "uf": "DF",
    "nome": "Distrito Federal",
    "regiao": "CO",
    "path": "M487.5,426.9L487.5,427.1L469.7,427.2L471.2,416.7L485.5,416.7Z",
    "labelX": 479,
    "labelY": 422
  }
];

const REGIAO_COLORS: Record<string, { fill: string; stroke: string; light: string }> = {
  N:  { fill: "#059669", stroke: "#047857", light: "#d1fae5" },
  NE: { fill: "#d97706", stroke: "#b45309", light: "#fef3c7" },
  CO: { fill: "#7c3aed", stroke: "#6d28d9", light: "#ede9fe" },
  SE: { fill: "#2563eb", stroke: "#1d4ed8", light: "#dbeafe" },
  S:  { fill: "#db2777", stroke: "#be185d", light: "#fce7f3" },
};

function getHeatColor(ocorrencias: number, max: number, regiao: string) {
  if (max === 0 || ocorrencias === 0) return { fill: "#f1f5f9", stroke: "#cbd5e1", opacity: 1 };
  const pct = ocorrencias / max;
  const rc = REGIAO_COLORS[regiao];
  if (pct > 0.75) return { fill: rc.fill, stroke: rc.stroke, opacity: 1 };
  if (pct > 0.5)  return { fill: rc.fill, stroke: rc.stroke, opacity: 0.8 };
  if (pct > 0.25) return { fill: rc.fill, stroke: rc.stroke, opacity: 0.55 };
  if (pct > 0.05) return { fill: rc.fill, stroke: rc.stroke, opacity: 0.3 };
  return { fill: rc.light, stroke: rc.stroke, opacity: 0.6 };
}

const currencyBRL = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);
const currencyCompact = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 }).format(n);

export function BrazilMap({ data, onEstadoClick, selectedEstado }: BrazilMapProps) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; uf: string } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const dataMap = new Map(data.map(d => [d.uf, d]));
  const max = Math.max(...data.map(d => d.totalOcorrencias), 1);
  const selectedData = selectedEstado ? dataMap.get(selectedEstado) : null;
  const hoveredState = hovered ? ESTADOS_SVG.find(e => e.uf === hovered) : null;
  const hoveredData = hovered ? dataMap.get(hovered) : null;

  function handleMouseMove(e: React.MouseEvent<SVGElement>, uf: string) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    setTooltip({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top - 10,
      uf,
    });
  }

  return (
    <div className="flex flex-col lg:flex-row gap-6">
      {/* SVG Map */}
      <div className="flex-1 min-w-0 relative">
        <div className="bg-gradient-to-br from-slate-50 to-blue-50 rounded-2xl p-4 border border-slate-200 shadow-sm relative overflow-hidden">
          {/* Background grid subtle */}
          <div className="absolute inset-0 opacity-5"
            style={{ backgroundImage: "radial-gradient(#64748b 1px, transparent 1px)", backgroundSize: "20px 20px" }} />

          <svg
            ref={svgRef}
            viewBox="0 0 760 820"
            className="w-full h-auto max-h-[580px] relative z-10"
            style={{ filter: "drop-shadow(0 8px 24px rgba(0,0,0,0.12))" }}
          >
            <defs>
              {ESTADOS_SVG.map(e => {
                const rc = REGIAO_COLORS[e.regiao];
                return (
                  <radialGradient key={`grad-${e.uf}`} id={`grad-${e.uf}`} cx="50%" cy="40%" r="60%">
                    <stop offset="0%" stopColor={rc.light} />
                    <stop offset="100%" stopColor={rc.fill} />
                  </radialGradient>
                );
              })}
              <filter id="glow">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
              <filter id="shadow">
                <feDropShadow dx="0" dy="2" stdDeviation="3" floodOpacity="0.25" />
              </filter>
            </defs>

            {ESTADOS_SVG.map((e) => {
              const d = dataMap.get(e.uf);
              const oc = d?.totalOcorrencias ?? 0;
              const color = getHeatColor(oc, max, e.regiao);
              const isSel = selectedEstado === e.uf;
              const isHov = hovered === e.uf;
              const hasData = !!d;
              const rc = REGIAO_COLORS[e.regiao];

              return (
                <g
                  key={e.uf}
                  style={{ cursor: "pointer" }}
                  onClick={() => onEstadoClick(isSel ? "" : e.uf)}
                  onMouseEnter={() => { setHovered(e.uf); }}
                  onMouseLeave={() => { setHovered(null); setTooltip(null); }}
                  onMouseMove={(ev) => handleMouseMove(ev, e.uf)}
                >
                  {/* Glow behind selected */}
                  {isSel && (
                    <path
                      d={e.path}
                      fill={rc.fill}
                      opacity={0.35}
                      style={{ transform: "scale(1.04)", transformOrigin: `${e.labelX}px ${e.labelY}px`, filter: "blur(8px)" }}
                    />
                  )}

                  <path
                    d={e.path}
                    fill={isSel
                      ? rc.fill
                      : isHov && hasData
                        ? `url(#grad-${e.uf})`
                        : hasData
                          ? rc.fill
                          : "#f1f5f9"}
                    fillOpacity={isSel ? 1 : isHov ? 0.95 : hasData ? color.opacity : 0.7}
                    stroke={isSel ? rc.stroke : isHov && hasData ? rc.fill : "#94a3b8"}
                    strokeWidth={isSel ? 2.5 : isHov ? 2 : 0.8}
                    style={{
                      transform: isSel || isHov ? "scale(1.02)" : "scale(1)",
                      transformOrigin: `${e.labelX}px ${e.labelY}px`,
                      transition: "all 0.2s ease",
                      filter: isSel ? "url(#shadow)" : "none",
                    }}
                  />

                  {/* Label UF */}
                  <text
                    x={e.labelX}
                    y={e.labelY}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={e.uf === "DF" ? 6 : e.uf === "SE" || e.uf === "AL" ? 8 : 10}
                    fontWeight="700"
                    fill={isSel || (hasData && color.opacity > 0.5) ? "white" : "#475569"}
                    style={{ pointerEvents: "none", userSelect: "none" }}
                  >
                    {e.uf}
                  </text>

                  {/* Ocorrências count */}
                  {oc > 0 && e.uf !== "DF" && (
                    <text
                      x={e.labelX}
                      y={e.labelY + 11}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={7}
                      fontWeight="600"
                      fill={isSel || color.opacity > 0.5 ? "rgba(255,255,255,0.85)" : "#64748b"}
                      style={{ pointerEvents: "none", userSelect: "none" }}
                    >
                      {oc}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Floating Tooltip */}
          {tooltip && hoveredState && (
            <div
              className="absolute z-20 pointer-events-none"
              style={{ left: tooltip.x + 12, top: tooltip.y - 40 }}
            >
              <div className="bg-slate-900 text-white rounded-xl shadow-2xl px-3 py-2 text-xs whitespace-nowrap border border-slate-700">
                <div className="font-bold text-sm">{hoveredState.nome} ({hoveredState.uf})</div>
                {hoveredData ? (
                  <>
                    <div className="text-slate-300 mt-0.5">{hoveredData.totalOcorrencias} ocorrências</div>
                    {hoveredData.nichos[0] && (
                      <div className="text-slate-400 text-[11px]">Top: {hoveredData.nichos[0].nicho}</div>
                    )}
                  </>
                ) : (
                  <div className="text-slate-400">Sem dados disponíveis</div>
                )}
              </div>
            </div>
          )}

          {/* Legend */}
          <div className="mt-3 flex flex-wrap gap-3 justify-center text-[11px] text-slate-500">
            {Object.entries({ N: "Norte", NE: "Nordeste", CO: "Centro-Oeste", SE: "Sudeste", S: "Sul" }).map(([k, label]) => (
              <span key={k} className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: REGIAO_COLORS[k].fill }} />
                {label}
              </span>
            ))}
            <span className="ml-2 flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded bg-slate-200 border border-slate-300 inline-block" />
              Sem dados
            </span>
          </div>
        </div>
      </div>

      {/* Detail Panel */}
      <div className="w-full lg:w-96">
        {selectedEstado && selectedData ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-lg p-5 sticky top-4">
            {/* Header */}
            <div className="flex items-start justify-between mb-4">
              <div>
                <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mb-1`}
                  style={{
                    background: REGIAO_COLORS[ESTADOS_SVG.find(e => e.uf === selectedEstado)?.regiao ?? "N"].light,
                    color: REGIAO_COLORS[ESTADOS_SVG.find(e => e.uf === selectedEstado)?.regiao ?? "N"].fill
                  }}>
                  {({ N: "Norte", NE: "Nordeste", CO: "Centro-Oeste", SE: "Sudeste", S: "Sul" } as Record<string, string>)[ESTADOS_SVG.find(e => e.uf === selectedEstado)?.regiao ?? "N"]}
                </span>
                <h3 className="text-xl font-black text-slate-800">
                  {ESTADOS_SVG.find(e => e.uf === selectedEstado)?.nome}
                </h3>
              </div>
              <button onClick={() => onEstadoClick("")}
                className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 text-sm transition">
                ✕
              </button>
            </div>

            {/* Stats */}
            <div className="p-4 rounded-xl mb-4"
              style={{ background: REGIAO_COLORS[ESTADOS_SVG.find(e => e.uf === selectedEstado)?.regiao ?? "N"].light }}>
              <p className="text-xs font-semibold uppercase tracking-wider mb-1"
                style={{ color: REGIAO_COLORS[ESTADOS_SVG.find(e => e.uf === selectedEstado)?.regiao ?? "N"].fill }}>
                Total de Ocorrências
              </p>
              <p className="text-4xl font-black"
                style={{ color: REGIAO_COLORS[ESTADOS_SVG.find(e => e.uf === selectedEstado)?.regiao ?? "N"].fill }}>
                {selectedData.totalOcorrencias}
              </p>
            </div>

            {/* Niches */}
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              Top {selectedData.nichos.length} Nichos
            </h4>
            <div className="space-y-2 max-h-[380px] overflow-y-auto">
              {selectedData.nichos.map((n, idx) => {
                const trend = { alta: { icon: "↑", cls: "bg-emerald-50 text-emerald-700" }, estavel: { icon: "→", cls: "bg-slate-100 text-slate-600" }, queda: { icon: "↓", cls: "bg-red-50 text-red-600" } }[n.tendencia];
                const regionColor = REGIAO_COLORS[ESTADOS_SVG.find(e => e.uf === selectedEstado)?.regiao ?? "N"].fill;
                return (
                  <div key={idx} className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 transition bg-white">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full text-[10px] font-black text-white flex items-center justify-center"
                          style={{ background: regionColor }}>
                          {idx + 1}
                        </span>
                        <span className="font-semibold text-sm text-slate-800">{n.nicho}</span>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${trend.cls}`}>
                        {trend.icon} {n.tendencia}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-slate-50 rounded-lg p-2">
                        <span className="block text-[9px] text-slate-400 uppercase tracking-wider mb-0.5">Volume</span>
                        <span className="font-bold text-slate-700">{n.ocorrencias}</span>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2">
                        <span className="block text-[9px] text-slate-400 uppercase tracking-wider mb-0.5">Vol. médio/contrato</span>
                        <span className="font-bold text-slate-700 text-[11px]">{currencyBRL(n.precoMedio)}</span>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2">
                        <span className="block text-[9px] text-slate-400 uppercase tracking-wider mb-0.5">Ticket</span>
                        <span className="font-bold text-slate-700">{currencyCompact(n.ticketTotal)}</span>
                      </div>
                    </div>
                    {n.exemplos.length > 0 && (
                      <p className="text-[11px] text-slate-400 mt-2 italic leading-tight line-clamp-2">
                        {n.exemplos.slice(0, 2).join(" • ")}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="h-full min-h-[300px] rounded-2xl border-2 border-dashed border-slate-200 flex flex-col items-center justify-center text-center p-8 bg-gradient-to-br from-slate-50 to-white">
            <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center text-3xl mb-4">🗺️</div>
            <p className="font-semibold text-slate-600 text-sm">Selecione um estado</p>
            <p className="text-slate-400 text-xs mt-1">Clique em qualquer estado no mapa para ver os nichos e tendências</p>
          </div>
        )}
      </div>
    </div>
  );
}
