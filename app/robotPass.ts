import type { Graphics } from './graphics'
import { N8AOPass } from 'n8ao'
import {
  ConstantAlphaFactor, CustomBlending, Matrix4, OneMinusConstantAlphaFactor,
  PerspectiveCamera, Scene, ShaderMaterial, Vector3, WebGLRenderer, WebGLRenderTarget
} from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

// Start centered for orbiting, then integrate symmetric subpixel pairs at rest.
const offsets = [[0,0],[-3,1],[3,-1],[-1,-3],[1,3],[-2,4],[2,-4],[-4,-2],[4,2]]

export function createRobotPass(scene:Scene, sample:WebGLRenderTarget, history:WebGLRenderTarget,
  quality:Graphics, msaa:boolean) {
  const lens = new PerspectiveCamera()
  const ao = new N8AOPass(scene,lens,2,2)
  Object.assign(ao.configuration,{
    halfRes:true, aoSamples:quality.ao, denoiseSamples:quality.ao < 9 ? 4 : 6, denoiseRadius:5,
    intensity:1.15, distanceFalloff:.65, gammaCorrection:false, depthMips:false
  })
  // Keep coverage AA while moving, when there is no usable history.
  ao.beautyRenderTarget.samples = msaa && quality.scale >= 80 ? 2 : 0
  const blend = new ShaderMaterial({
    uniforms:{frame:{value:sample.texture}},
    vertexShader:'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:'varying vec2 coord; uniform sampler2D frame; void main(){gl_FragColor=texture2D(frame,coord);}',
    depthTest:false, depthWrite:false, transparent:true, blending:CustomBlending,
    blendSrc:ConstantAlphaFactor, blendDst:OneMinusConstantAlphaFactor
  })
  const average = new FullScreenQuad(blend)
  const previous = new Matrix4(), view = new Matrix4(), lastSun = new Vector3()
  let count = 0, lastScale = 0

  return {
    reset(){ lastScale = 0 },
    render(gl:WebGLRenderer, camera:PerspectiveCamera, sun:Vector3, scale:number,
      updateReflection:(lightingChanged:boolean)=>void, moving = false) {
      camera.updateMatrixWorld()
      view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      const width = Math.floor(sample.width), height = Math.floor(sample.height)
      const resized = ao.width!==width || ao.height!==height
      const lightingChanged = resized || scale!==lastScale || !lastSun.equals(sun)
      if (moving || lightingChanged || !view.equals(previous)) count = 0
      if (count === quality.temporal) return

      const target = gl.getRenderTarget()
      const alpha = gl.getClearAlpha(), clear = gl.autoClear
      try {
        gl.autoClear = true
        gl.setClearAlpha(0)
        if (!count) {
          if (resized) ao.setSize(width,height)
          ao.configuration.aoRadius = .022*scale
          updateReflection(lightingChanged)
          previous.copy(view)
          lastSun.copy(sun)
          lastScale = scale
        }
        // Only jitter the robot. The reflection and ocean always use the true view.
        lens.copy(camera,false)
        const [x,y] = offsets[count]
        lens.projectionMatrix.elements[8] += x/(4*width)
        lens.projectionMatrix.elements[9] += y/(4*height)
        lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert()
        ao.render(gl,sample)

        gl.setRenderTarget(history)
        gl.autoClear = false
        blend.blendAlpha = 1/(++count)
        average.render(gl)
      } finally {
        gl.autoClear = clear
        gl.setClearAlpha(alpha)
        gl.setRenderTarget(target)
      }
    },
    dispose(){
      // N8AO 2.1 inherits an empty Pass.dispose(). Release its owned buffers.
      for (const resource of [
        ao.beautyRenderTarget, ao.writeTargetInternal, ao.readTargetInternal,
        ao.accumulationRenderTarget, ao.depthDownsampleTarget, ao.depthDownsampleQuad,
        ao.effectShaderQuad, ao.poissonBlurQuad, ao.accumulationQuad,
        ao.effectCompositerQuad, ao.bluenoise, blend, average
      ]) resource?.dispose()
    }
  }
}
