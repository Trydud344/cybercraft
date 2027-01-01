import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useFBO } from '@react-three/drei'
import { BlendFunction, BloomEffect, EffectPass, ToneMappingEffect, ToneMappingMode, FXAAEffect, VignetteEffect } from 'postprocessing'
import { HalfFloatType, ShaderMaterial, PerspectiveCamera } from 'three'
import { N8AOPass } from 'n8ao'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

// Approximate separable Catmull-Rom with five bilinear reads. Combine the two
// inner weights on each axis and omit the four low-weight corner products.
const upscaleShader = /* glsl */ `
uniform sampler2D source;
varying vec2 coord;

void main(){
  vec2 size = vec2(textureSize(source,0));
  vec2 pixel = coord*size - .5;
  vec2 f = fract(pixel);
  vec2 origin = floor(pixel) + .5;
  vec2 w0 = -.5*f*(1.-f)*(1.-f);
  vec2 w3 = -.5*f*f*(1.-f);
  vec2 w2 = f*(.5+f*(2.-1.5*f));
  vec2 inner = 1.-w0-w3;
  vec2 mid = (origin+w2/inner)/size;
  vec2 lo = (origin-1.)/size;
  vec2 hi = (origin+2.)/size;
  vec3 center = texture2D(source,mid).rgb;
  vec3 sides = texture2D(source,vec2(lo.x,mid.y)).rgb*w0.x
             + texture2D(source,vec2(hi.x,mid.y)).rgb*w3.x;
  vec3 ends = texture2D(source,vec2(mid.x,lo.y)).rgb*w0.y
            + texture2D(source,vec2(mid.x,hi.y)).rgb*w3.y;
  float weight = 1.-(w0.x+w3.x)*(w0.y+w3.y);
  vec3 cubic = (center*inner.x*inner.y+sides*inner.y+ends*inner.x)/weight;

  // Limit undershoot in shadows and overshoot near white highlights.
  vec3 color = clamp(cubic,center*.7,center+.25*(1.-center));
  gl_FragColor = vec4(color,1.);
  #include <colorspace_fragment>
}`

type OutputProps = {playing:boolean,aoSamples:number,msaa:boolean,width:number, height:number, levels:number, upscale:boolean}

export function SceneOutput({playing,aoSamples,msaa,width,height,levels,upscale}:OutputProps){
  const {gl,camera,scene} = useThree()
  const input = useFBO(width,height,{depthBuffer:true})
  const mapped = useFBO(upscale ? width : 1,upscale ? height : 1,{depthBuffer:false})
  const effects = useRef<EffectPass>(null!)
  const ambientOcclusion = useRef<N8AOPass | null>(null)
  const output = useRef<FullScreenQuad>(null!)

  // Keep the expensive scene, bloom and AgX passes at internal resolution.
  // Only the final reconstruction runs at the full display resolution.
  useLayoutEffect(()=>{
    const bloom = new BloomEffect({
      blendFunction:BlendFunction.ADD, levels, intensity:.65, luminanceThreshold:.85,
      luminanceSmoothing:.18, radius:.64, mipmapBlur:true
    })
    const pass = new EffectPass(camera,...(playing?[new FXAAEffect(),new VignetteEffect({offset:.34,darkness:.32})]:[bloom]),new ToneMappingEffect({mode:ToneMappingMode.AGX}))
    pass.initialize(gl,false,HalfFloatType)
    effects.current = pass
    return ()=>{pass.dispose();if(playing)bloom.dispose()}
  },[gl,camera,levels,playing])

  useLayoutEffect(()=>{
    if(!playing || !(camera instanceof PerspectiveCamera))return
    const ao = new N8AOPass(scene,camera,2,2)
    Object.assign(ao.configuration,{
      halfRes:true, aoSamples, aoRadius:.13, denoiseSamples:6, denoiseRadius:5,
      intensity:2.1, distanceFalloff:.8, gammaCorrection:false, depthMips:false
    })
    ao.beautyRenderTarget.samples=msaa?2:0
    ambientOcclusion.current=ao
    return ()=>{
      ambientOcclusion.current=null
      for(const resource of [ao.beautyRenderTarget, ao.writeTargetInternal, ao.readTargetInternal,
        ao.accumulationRenderTarget, ao.depthDownsampleTarget, ao.depthDownsampleQuad,
        ao.effectShaderQuad, ao.poissonBlurQuad, ao.accumulationQuad, ao.effectCompositerQuad, ao.bluenoise,
        ao.transparencyRenderTargetDWFalse, ao.transparencyRenderTargetDWTrue]) resource?.dispose()
    }
  },[playing,scene,camera,aoSamples,msaa])

  useLayoutEffect(()=>{
    ambientOcclusion.current?.setSize(width,height)
    effects.current.setSize(width,height)
    effects.current.renderToScreen = !upscale
  },[width,height,levels,upscale,camera,gl,playing,aoSamples,msaa])

  useLayoutEffect(()=>{
    if (!upscale) return
    const quad = new FullScreenQuad(new ShaderMaterial({
      uniforms:{source:{value:mapped.texture}},
      vertexShader:'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:upscaleShader,
      depthTest:false, depthWrite:false
    }))
    output.current = quad
    return ()=>{
      quad.material.dispose()
      quad.dispose()
    }
  },[mapped,upscale])

  useFrame(({scene},dt)=>{
    if(ambientOcclusion.current) ambientOcclusion.current.render(gl,input)
    else {
      gl.setRenderTarget(input)
      gl.render(scene,camera)
    }
    effects.current.render(gl,input,mapped,dt)
    if (upscale) {
      gl.setRenderTarget(null)
      output.current.render(gl)
    }
  },1)
  return null
}
