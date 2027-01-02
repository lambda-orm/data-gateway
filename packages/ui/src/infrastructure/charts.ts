import { init, use, type EChartsType } from 'echarts/core'
import { BarChart, FunnelChart, GaugeChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart, TreemapChart } from 'echarts/charts'
import { DataZoomSliderComponent, GridComponent, LegendScrollComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapContinuousComponent } from 'echarts/components'
import { LabelLayout } from 'echarts/features'
import { SVGRenderer } from 'echarts/renderers'

/** ECharts with only what the cards of a dashboard draw; read when the first one is shown (components/EChart.tsx) */
use([BarChart, FunnelChart, GaugeChart, HeatmapChart, LineChart, PieChart, RadarChart, ScatterChart, TreemapChart,
	DataZoomSliderComponent, GridComponent, LegendScrollComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapContinuousComponent, LabelLayout, SVGRenderer])

/** a chart in an element; one without size yet (hidden, or a document without layout) takes one until it is resized */
export const chartIn = (element: HTMLElement): EChartsType =>
	init(element, undefined, { renderer: 'svg', ...(element.clientWidth && element.clientHeight ? {} : { width: 480, height: 240 }) })
