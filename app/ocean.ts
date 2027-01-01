import { waves } from './waves'

export const robotYaw = .54

// The sunrise shifts with framing. Keep the moon and its light opposite it.
const dawnOffset = 0.095
const moonAltitude = 0.245
export function moonPosition(aspect: number): [number, number, number] {
  const azimuth = Math.atan(dawnOffset * Math.min(aspect, 1.8))
  return [-Math.sin(azimuth), Math.tan(moonAltitude), Math.cos(azimuth)]
}

export const vertexShader = /* glsl */ `
varying vec3 ray;
varying vec2 screen;
void main(){
  screen=uv;
  vec3 local = vec3((position.xy+projectionMatrix[2].xy)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]),-1.);
  ray = local * mat3(viewMatrix);
  gl_Position = vec4(position.xy,1.,1.);
}`

export const fragmentShader = /* glsl */ `
varying vec3 ray;
varying vec2 screen;
uniform vec3 sun;
uniform sampler2D atmosphere, sky, moon, reflection, robot;
uniform float robotScale;
uniform bool playing;
uniform float time, aspect;
uniform vec4 drops[12];
uniform vec3 meteorStart, meteorEnd;
uniform float meteorProgress;

float hash(vec2 p){
  vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
${waves}
float bell(float x){return exp(-x*x);}

// Measure distance along and across the meteor's great-circle path.
vec3 meteor(float az, float elevation){
  float t=meteorProgress;
  if(t<0. || t>=1.) return vec3(0.);
  vec3 direction=vec3(sin(az)*cos(elevation),sin(elevation),-cos(az)*cos(elevation));
  vec3 head=normalize(mix(meteorStart,meteorEnd,t));
  if(dot(direction,head)<.92) return vec3(0.);
  vec3 axis=normalize(cross(meteorStart,meteorEnd));
  float behind=dot(direction,cross(head,axis));
  float across=abs(dot(direction,axis));
  float reach=min(.19,length(head-meteorStart));
  float taper=1.-smoothstep(0.,max(.001,reach),abs(behind));
  float trail=taper*taper*bell(min(behind,0.)/.0014);
  float core=bell(length(direction-head)/.0019);
  float glow=bell(length(direction-head)/.006);
  float light=trail*(.74*bell(across/.00094)+.10*bell(across/.0035));
  light+=.73*core+.13*glow;
  return vec3(.91,.96,1.)*light*smoothstep(0.,.16,t)*(1.-smoothstep(.52,1.,t));
}

vec3 stars(float az, float elevation, float blur){
  vec2 uv=vec2(az*.15915494,min(elevation/1.5708,.999));
  float veil=smoothstep(.025,.36,elevation);
  return meteor(az,elevation) + texture2D(sky,uv,blur).rgb*veil*(1.05+.016*sin(time*.8+uv.x*2457.+uv.y*643.));
}

// Tangent plane facing the observer, opposite the dawn azimuth.
vec2 moonOffset(vec3 direction, float center){
  vec3 horizon=vec3(-sin(center),0.,cos(center));
  vec3 right=vec3(-cos(center),0.,-sin(center));
  vec3 up=vec3(0.,1.,0.);
  float altitude=${moonAltitude};
  vec3 axis=horizon*cos(altitude)+up*sin(altitude);
  vec3 vertical=up*cos(altitude)-horizon*sin(altitude);
  if(dot(direction,axis)<=0.) return vec2(10.);
  return vec2(dot(direction,right),dot(direction,vertical))
       /max(.01,dot(direction,axis));
}

vec2 ripple(vec2 p){
  vec2 wave=vec2(0.);
  for(int i=0;i<12;i++){
    float age=time-drops[i].z;
    if(age<2. && age>=0.){
      float d=distance(p,drops[i].xy)-age*1.25;
      vec2 delta=p-drops[i].xy;
      wave+=drops[i].w*delta/max(length(delta),.001)*sin(d*25.)*bell(d*3.8)*exp(-age*1.6)*smoothstep(0.,.12,age);
    }
  }
  return wave;
}

vec3 daylight(vec3 ray, float width){
  float az=acos(clamp(dot(normalize(ray.xz),normalize(sun.xz)),-1.,1.));
  float el=asin(clamp(abs(ray.y),0.,1.));
  vec3 light=texture2D(atmosphere,vec2(az/3.14159265,sqrt(el/1.57079633))).rgb;
  vec3 disc=mix(vec3(1.,.32,.08),vec3(1.,.96,.84),smoothstep(.0,.28,sun.y));
  float d=distance(ray,sun);
  return sRGBTransferOETF(vec4(1.-exp(-light*7.),1.)).rgb
    +disc*2.*(1.-smoothstep(width*.85,width,d))*smoothstep(-.015,.01,sun.y);
}

// Ground coordinates in model metres, folded across the two chassis axes.
vec2 footprint(vec2 p){
  float a = ${robotYaw};
  return abs(mat2(cos(a),sin(a),-sin(a),cos(a))*p/robotScale);
}

void main(){
  vec3 dir=normalize(ray);
  float az=atan(dir.x,-dir.z);
  float h=asin(dir.y);
  float center=atan(${dawnOffset}*min(aspect,1.8));
  float night=1.-smoothstep(-.16,.015,sun.y);
  vec3 c=vec3(.012,.019,.047);
  vec3 silver=vec3(.75,.86,1.);
  float radius=.029;
  vec3 lunarRadiance=vec3(0.);
  if(h>=0.){
    c+=stars(az,h,-.45);
    vec2 offset=moonOffset(dir,center);
    float d=length(offset);
    float edge=max(.0001,fwidth(d));
    c+=silver*.067*bell(d/.19);
    if(d<radius+edge){
      // The 626px lunar disc is centered in a 730px square.
      vec3 surface=texture2D(moon,.5+offset*(313./730.)/radius).rgb;
      float mask=1.-smoothstep(radius-edge,radius+edge,d);
      // Feed linear HDR light to bloom after scene occlusion.
      float terrain=dot(surface,vec3(.2126,.7152,.0722));
      lunarRadiance=vec3(.94,.97,1.)*4.5*pow(terrain,3.2)*mask;
      c*=1.-mask;
    }
    c=c*night+daylight(dir,.017);
    lunarRadiance*=night;
  }else{
    // Intersect the view ray with the infinite water plane.
    vec2 p=cameraPosition.xz+dir.xz*cameraPosition.y/max(.0001,-dir.y);
    vec3 field=waveField(p,length(fwidth(p)));
    vec2 slope=field.xy+.048*ripple(p);
    vec3 N=normalize(vec3(-slope.x,1.,-slope.y));
    vec3 R=reflect(dir,N);
    float y=asin(clamp(abs(R.y),0.,1.));
    float bearing=atan(R.x,-R.z);
    float fresnel=.04+.96*pow(1.-clamp(dot(-dir,N),0.,1.),5.);

    // The entire light path bends with the same normal as the reflected stars.
    c=vec3(.012,.022,.046)*(1.+field.z*24.);
    float tilt=-dot(slope,dir.xz);
    float sheen=smoothstep(-.027,.036,tilt);
    c+=vec3(.041,.062,.092)*sheen*sheen;
    float elevation=y+.23*sin(min(y*3.5,1.57))*(1.-smoothstep(.55,1.57,y));
    c+=night*stars(bearing,elevation,-.3)*(.32+.32*fresnel);
    // Wave slopes spread the moon vertically into broken silver highlights.
    vec3 facet=normalize(vec3(-slope.x*4.,1.,-slope.y*7.));
    vec2 lunar=moonOffset(reflect(dir,facet),center);
    float glint=bell(length(lunar)/radius);
    float haze=bell(lunar.x/.115)*bell(lunar.y/.26);
    float glitter=bell(lunar.x/.275)*bell(lunar.y/.34)*pow(sheen,4.);
    c+=night*silver*(1.65*glint+.16*haze+.55*glitter)*(.38+.62*fresnel);
    c*=.42+.58*night;
    c+=daylight(R,.027)*(.31+.69*fresnel);
    vec2 local=footprint(p);
    // Each wheel is centered 168 mm longitudinally and 207 mm laterally.
    float wheel=length((local-vec2(.168,.207))/vec2(.048,.026));
    float chassis=length(max(local-vec2(.15,.125),0.));
    float contact=.42*bell(chassis/.085)+.58*bell(wheel);
    float spread=smoothstep(.005,.24,chassis);
    vec2 shift=vec2(slope.x/aspect,tilt)*mix(.18,1.35,spread);
    vec2 uv=screen+shift;
    // The mip chain contains premultiplied linear radiance. Keep contact
    // edges sharp and blur the image progressively along the reflected ray.
    vec2 reflectionUV=playing?screen+vec2(slope.x/aspect,tilt)*.24:uv;
    vec4 bot=textureLod(reflection,vec2(reflectionUV.x,1.-reflectionUV.y),playing?1.5:spread*(1.9+min(length(slope)*18.,1.)));
    vec3 reflected=sRGBTransferOETF(vec4(bot.rgb/max(bot.a,.001),1.)).rgb;
    c=mix(c,reflected*(.32+.46*fresnel),bot.a*(playing?.73:1.));
    if(!playing)c*=1.-contact;

    // Distant water fades into the same air as the sky above the horizon.
    float range=length(p-cameraPosition.xz);
    float fog=1.-exp(-.009*max(range-7.,0.));
    vec3 horizon=daylight(normalize(vec3(dir.x,.004,dir.z)),.001)+night*vec3(.017,.026,.057);
    c=mix(c,horizon,.72*fog);
  }
  // Low blue airglow keeps the horizon readable through the AgX toe.
  c+=night*vec3(.014,.023,.043)*bell(h/.18);
  c*=1.-.52*smoothstep(.78,1.33,aspect)*(1.-smoothstep(.0,.62,screen.x));
  c+=(hash(gl_FragCoord.xy)-.5)*.005;
  gl_FragColor=sRGBTransferEOTF(vec4(max(c,0.),1.));
  gl_FragColor.rgb+=lunarRadiance;
  vec4 body=playing?vec4(0.):texture2D(robot,screen);
  gl_FragColor.rgb=body.rgb+gl_FragColor.rgb*(1.-body.a);
  #include <colorspace_fragment>
}`
