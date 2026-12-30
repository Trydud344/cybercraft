// Adapted from the water shader by afl_ext (2017–2024).
// MIT License
// Copyright (c) 2017-2024 afl_ext
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

export const waves = /* glsl */ `
const float waveHeight = .034 * .27;
uniform int waveCount;
const float WAVE_SPEED = .32;

// Accumulate height and analytical slope together, including the displacement
// each octave applies to the next. Fade wavelengths smaller than a pixel.
vec3 waveField(vec2 p, float footprint) {
  vec2 gradient = vec2(0.);
  mat2 jacobian = mat2(1.);
  float height = 0., weight = 1., frequency = 3.4, speed = 2.;
  float phase = length(p)*.1;
  vec2 phaseGradient = .1*p/max(length(p),.001);
  for(int i=0; i<waveCount; i++){
    float angle = float(i)*1232.399963;
    vec2 d = vec2(sin(angle),cos(angle));
    float a = dot(d,p)*frequency + time*WAVE_SPEED*speed + phase;
    float wave = exp(sin(a)-1.);
    float slope = wave*cos(a);
    float curvature = wave*(cos(a)*cos(a)-sin(a));
    vec2 da = (d*jacobian)*frequency + phaseGradient;
    float w = weight*(1./(1.+.32*footprint*frequency));
    height += w*(wave-.466);
    gradient += w*slope*da;
    p -= d*slope*w*.065;
    jacobian -= outerProduct(d,da)*curvature*w*.065;
    weight *= .80;
    frequency *= 1.18;
    speed *= 1.07;
  }
  return vec3(gradient,height)*(waveHeight/4.887);
}
`
