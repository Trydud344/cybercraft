import zones from './timezones.json'

const rad=Math.PI/180
const day=86400000
export type Place={latitude:number, longitude:number}

// Public-domain IANA tzdb zone.tab representative cities and tzdata.zi aliases.
export function localPlace(){
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
  const [latitude,longitude]=zones[zone] ?? [0,-new Date().getTimezoneOffset()/4]
  return {latitude,longitude}
}

// NOAA fractional-year approximation, with UTC minutes to avoid DST corrections.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
export function solarPosition(time:number,{latitude,longitude}:Place){
  const year=new Date(time).getUTCFullYear()
  const start=Date.UTC(year,0)
  const g=2*Math.PI*(time-start-day/2)/(Date.UTC(year+1,0)-start)
  const {sin,cos}=Math
  const correction=229.18*(.000075+.001868*cos(g)-.032077*sin(g)-.014615*cos(2*g)-.040849*sin(2*g))
  const dec=.006918-.399912*cos(g)+.070257*sin(g)-.006758*cos(2*g)+.000907*sin(2*g)
    -.002697*cos(3*g)+.00148*sin(3*g)
  const hour=((time%day)/60000+correction+4*longitude-720)*rad/4
  const lat=latitude*rad
  const east=-cos(dec)*sin(hour)
  const up=sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(hour)
  const north=cos(lat)*sin(dec)-sin(lat)*cos(dec)*cos(hour)
  return {east,up,north}
}

// Interpolate sunrise, daylight, sunset and night using actual solar elevation.
export function previewPhase({east,up}:ReturnType<typeof solarPosition>){
  const blend=Math.min(1,Math.max(0,(up+.14)/.18))
  const light=Math.min(1,Math.max(0,(up-.04)/.28))
  if(up<.04) return east>=0 ? 3+blend : 3-blend
  return east>=0 ? light : 2-light
}
