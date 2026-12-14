import { useEffect, useRef } from "react";
import * as echarts from "echarts";

interface Props {
  option: echarts.EChartsOption;
  className?: string;
  height?: number;
}

export function EChartBox({ option, className = "", height = 220 }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const instRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current);
    instRef.current = chart;
    const onResize = () => chart.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      chart.dispose();
      instRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (instRef.current) {
      instRef.current.setOption(option, { notMerge: true });
    }
  }, [option]);

  return <div ref={ref} style={{ height }} className={`w-full ${className}`} />;
}
