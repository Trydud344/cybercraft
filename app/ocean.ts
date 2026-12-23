import { waves } from './waves'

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
uniform sampler2D sky, reflection;
uniform float time, aspect;
uniform vec3 drops[12];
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

vec2 ripple(vec2 p){
  vec2 wave=vec2(0.);
  for(int i=0;i<12;i++){
    float age=time-drops[i].z;
    if(age<2. && age>=0.){
      float d=distance(p,drops[i].xy)-age*1.25;
      vec2 delta=p-drops[i].xy;
      wave+=delta/max(length(delta),.001)*sin(d*25.)*bell(d*3.8)*exp(-age*1.6)*smoothstep(0.,.12,age);
    }
  }
  return wave;
}

void main(){
  vec3 dir=normalize(ray);
  float az=atan(dir.x,-dir.z);
  float h=asin(dir.y);
  float center=atan(.095*min(aspect,1.8));
  float x=sin(az-center);
  float front=smoothstep(-.4,.6,cos(az-center));
  vec3 warm=vec3(1.,.82,.61);
  vec3 c=vec3(.012,.019,.047);
  if(h>=0.){
    c+=vec3(.032,.037,.052)*bell(x*1.65)*bell((h-.13)*6.);
    c+=vec3(.036,.105,.18)*bell(x*3.)*bell(h*25.)*front;
    c+=stars(az,h,-.45);
  }else{
    // Intersect the view ray with the infinite water plane.
    vec2 p=cameraPosition.xz+dir.xz*cameraPosition.y/max(.0001,-dir.y);
    vec3 field=waveField(p,length(fwidth(p)));
    vec2 slope=field.xy+.048*ripple(p);
    vec3 N=normalize(vec3(-slope.x,1.,-slope.y));
    vec3 R=reflect(dir,N);
    float y=asin(clamp(abs(R.y),0.,1.));
    float bearing=atan(R.x,-R.z);
    float dx=sin(bearing-center);
    float fresnel=.04+.96*pow(1.-clamp(dot(-dir,N),0.,1.),5.);

    // The entire light path bends with the same normal as the reflected stars.
    c=vec3(.012,.022,.046)*(1.+field.z*24.);
    c+=vec3(.17,.21,.31)*bell(dx*2.35)*bell(y*7.);
    c+=front*warm*(.62*bell(dx*6.8)*bell((y-.016)*24.)
                    +.29*bell(dx*4.6)*bell(y*10.));
    float tilt=-dot(slope,dir.xz);
    float sheen=smoothstep(-.027,.036,tilt);
    c+=vec3(.041,.062,.092)*sheen*sheen;
    c+=front*warm*bell(dx*5.)*pow(sheen,5.)*.46;
    float elevation=y+.23*sin(min(y*3.5,1.57))*(1.-smoothstep(.55,1.57,y));
    c+=stars(bearing,elevation,-.3)*(.32+.32*fresnel);
    vec2 shift=vec2(slope.x/aspect,tilt)*1.6;
    vec4 bot=texture2D(reflection,screen+shift);
    c*=1.-.7*exp(-dot(p,p)*.55);
    c=mix(c,sRGBTransferOETF(bot).rgb*(.25+.42*fresnel),bot.a);
  }
  float line=max(.00085,fwidth(h)*1.25);
  c+=front*bell(x*2.8)*bell(h/line)*vec3(.94,.88,.79);
  c*=1.-.52*smoothstep(.78,1.33,aspect)*(1.-smoothstep(.0,.62,screen.x));
  c+=(hash(gl_FragCoord.xy)-.5)*.005;
  gl_FragColor=sRGBTransferEOTF(vec4(max(c,0.),1.));
  #include <colorspace_fragment>
}`
