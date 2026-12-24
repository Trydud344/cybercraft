import { useFBO } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import { MathUtils, ShaderMaterial, Vector3 } from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

// Hillaire 2020, https://sebh.github.io/publications/egsr2020.pdf
// Three passes as in ArielOliveira/ProductionReadyAtmosphereRendering.
// Distances in km. Concentrate samples near the ground and the horizon.
const common = /* glsl */ `
varying vec2 coord;
const float earth = 6360.;
vec3 direction(float y){
  return vec3(sqrt(max(0.,1.-y*y)),y,0.);
}
float pathLength(vec3 origin,vec3 ray){
  float b=dot(origin,ray);
  float q=b*b-dot(origin,origin);
  float ground=q+earth*earth;
  if(b<0. && ground>=0.) return -b-sqrt(ground);
  return -b+sqrt(q+6460.*6460.);
}
vec3 medium(float h,out vec3 air,out float dust){
  air=vec3(.005802,.013558,.0331)*exp(-h/8.);
  dust=.003996*exp(-h/1.2);
  vec3 ozone=vec3(.00065,.001881,.000085)*max(0.,1.-abs(h-25.)/15.);
  return air+1.11*dust+ozone;
}
vec3 originAt(float v){
  return vec3(0.,earth+100.*v*v,0.);
}
`

const transmission = /* glsl */ `
void main(){
  vec3 p=originAt(coord.y);
  vec3 ray=direction(coord.x*2.-1.);
  float stepSize=pathLength(p,ray)/48.;
  vec3 depth=vec3(0.);
  if(length(p+ray*stepSize*48.)<earth+1.) {
    gl_FragColor=vec4(0.);
    return;
  }
  for(int i=0;i<48;i++){
    vec3 air;
    float dust;
    depth+=medium(length(p+ray*(float(i)+.5)*stepSize)-earth,air,dust)*stepSize;
  }
  gl_FragColor=vec4(exp(-depth),1.);
}
`

const scattering = /* glsl */ `
uniform sampler2D directLight;
#ifdef VIEW
uniform sampler2D indirectLight;
uniform vec3 sun;
#endif

vec3 integrate(vec3 origin,vec3 ray,vec3 light,out vec3 fraction){
  float mu=dot(ray,light);
  float rayleigh=.0596831*(1.+mu*mu);
  float mie=.0795775*.36/pow(1.64-1.6*mu,1.5);
  float distanceToEdge=pathLength(origin,ray);
  vec3 throughput=vec3(1.), radiance=vec3(0.);
  fraction=vec3(0.);
  for(int i=0;i<STEPS;i++){
    float a=float(i)/float(STEPS), b=float(i+1)/float(STEPS);
    float ds=(b*b-a*a)*distanceToEdge;
    vec3 p=origin+ray*(a*a*distanceToEdge+.5*ds);
    float h=max(0.,length(p)-earth);
    vec3 air;
    float dust;
    vec3 loss=medium(h,air,dust);
    vec3 attenuation=exp(-loss*ds);
    vec3 weight=throughput*(1.-attenuation)/max(loss,vec3(1e-9));
    vec2 st=vec2(.5+.5*dot(normalize(p),light),sqrt(h*.01));
    vec3 source=texture2D(directLight,st).rgb*(air*rayleigh+dust*mie);
    #ifdef VIEW
      source+=texture2D(indirectLight,st).rgb*(air+dust);
    #endif
    radiance+=source*weight;
    fraction+=(air+dust)*weight;
    throughput*=attenuation;
  }
  return radiance;
}
void main(){
  vec3 f;
  #ifdef VIEW
    float az=coord.x*3.14159265;
    float el=coord.y*coord.y*1.57079633;
    vec3 ray=vec3(cos(az)*cos(el),sin(el),sin(az)*cos(el));
    vec3 color=integrate(originAt(.01),ray,direction(sun.y),f);
  #else
    // Spherical average and geometric series for higher scattering orders.
    vec3 sum=vec3(0.), feedback=vec3(0.);
    for(int i=0;i<64;i++){
      float t=float(i)+.5;
      vec3 ray=direction(t/32.-1.);
      ray.xz=ray.x*vec2(cos(t*2.399963),sin(t*2.399963));
      sum+=integrate(originAt(coord.y),ray,direction(coord.x*2.-1.),f);
      feedback+=f;
    }
    vec3 color=sum/max(64.-feedback,vec3(.001));
  #endif
  gl_FragColor=vec4(color,1.);
}
`

export function useAtmosphere(){
  const gl = useThree(s=>s.gl)
  const direct = useFBO(256,96,{depthBuffer:false})
  const indirect = useFBO(32,32,{depthBuffer:false})
  const view = useFBO(256,128,{depthBuffer:false})
  const sun = useMemo(()=>new Vector3(),[])
  const target = useRef(.075)
  const angle = useRef(target.current)
  const passes = useMemo(()=>{
    function pass(source:string){
      return new FullScreenQuad(new ShaderMaterial({
        uniforms:{directLight:{value:direct.texture}, indirectLight:{value:indirect.texture}, sun:{value:sun}},
        vertexShader:'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader:common+source,
        depthTest:false, depthWrite:false
      }))
    }
    return {
      transmittance:pass(transmission),
      multiple:pass('#define STEPS 20\n'+scattering),
      sky:pass('#define VIEW\n#define STEPS 36\n'+scattering),
      initialized:false
    }
  },[direct,indirect,sun])

  useEffect(()=>{
    const canvas=gl.domElement
    function wheel(event:WheelEvent){
      if(event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const unit=event.deltaMode===1 ? 16 : event.deltaMode===2 ? canvas.clientHeight : 1
      target.current+=MathUtils.clamp(event.deltaY*unit,-240,240)*Math.PI/1800
    }
    function reset(){ passes.initialized=false }
    canvas.addEventListener('wheel',wheel,{passive:false})
    canvas.addEventListener('webglcontextrestored',reset)
    return ()=>{
      canvas.removeEventListener('wheel',wheel)
      canvas.removeEventListener('webglcontextrestored',reset)
      for(const quad of [passes.transmittance,passes.multiple,passes.sky]){
        quad.material.dispose()
        quad.dispose()
      }
      reset()
    }
  },[gl,passes])

  useFrame(({size},dt)=>{
    const az=Math.atan(.095*Math.min(size.width/size.height,1.8))
    const previous=angle.current
    angle.current=MathUtils.damp(previous,target.current,10,dt)
    if(Math.abs(target.current-angle.current)<.0001) angle.current=target.current
    const horizontal=Math.cos(angle.current)
    sun.set(Math.sin(az)*horizontal,Math.sin(angle.current),-Math.cos(az)*horizontal)
    if(passes.initialized && previous===angle.current) return
    const saved=gl.getRenderTarget()
    if(!passes.initialized){
      gl.setRenderTarget(direct)
      passes.transmittance.render(gl)
      gl.setRenderTarget(indirect)
      passes.multiple.render(gl)
      passes.initialized=true
    }
    gl.setRenderTarget(view)
    passes.sky.render(gl)
    gl.setRenderTarget(saved)
  },-3)
  return {sun,atmosphere:view.texture}
}
