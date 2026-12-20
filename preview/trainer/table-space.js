(() => {
  'use strict';

  // The player's fingers bring the spread pair along when turning or
  // leaning. The other cards and the packet's resting mark stay on the felt.
  function heldPair(camera,hero) {
    const pivot=new THREE.Matrix4(),axis=new THREE.Matrix4();
    const at=new THREE.Vector3(),rotation=new THREE.Quaternion();
    const unit=new THREE.Vector3(),rest=new THREE.Vector3(hero.x,hero.y,hero.z);
    const normal=new THREE.Quaternion();
    const widthFor=(w,h)=>Math.max(57,Math.min(w*.19,h*.14,105));
    let W,H,view,home,reach;
    function frame(width,height,pose,down,extension=0) {
      W=width; H=height; view=pose; home=down; reach=extension;
    }
    function carry(model,lean,pull,opened,restFraction=.54) {
      const t=view.lift;
      // Pivot about the centre of the open paper, accounting for its hinge
      // and railward pull. This handles the flat and upright preferences.
      const length=hero.width*10/7;
      const y=length*.5*Math.cos(lean),z=length*(.5+pull-.5*Math.sin(lean));
      const c=Math.cos(home.pitch),s=Math.sin(home.pitch);
      const dy=hero.y+y-home.eyeY,dz=hero.z+z-home.eyeZ;
      const depth=-s*dy-c*dz;
      const restY=home.dy*H-(c*dy-s*dz)*home.f/depth;
      const cardWidth=widthFor(W,H);
      const pixels=(1-t)*hero.width*home.f/depth+t*cardWidth;
      // Rest just above halfway so the shortest cards still have a 44px
      // target. Bring the same face back to its full reading height.
      const visible=restFraction+(.96-restFraction)*reach;
      const centerY=(1-t)*restY+t*(H*.5-(visible-.5)*cardWidth*10/7);
      const centerX=Math.sin(view.yaw)*Math.min(W,H)*.085;
      // Aim along the current lens ray. Compensate for optical zoom so a
      // close-up of a distant chair doesn't enlarge the foreground hand.
      const distance=Math.min(depth,view.f*hero.width/pixels);
      const scale=distance*pixels/(view.f*hero.width);
      pivot.makeRotationX(home.pitch*(1-t)+(lean-.06)*t);
      pivot.premultiply(axis.makeRotationZ(-.027*t+.045*Math.sin(view.yaw)));
      pivot.setPosition(((.5-view.cx)*W+centerX)*distance/view.f,
        (view.dy*H-centerY)*distance/view.f,-distance);
      pivot.multiply(axis.makeTranslation(0,-y*scale,-z*scale)).premultiply(camera.matrixWorld);
      rotation.setFromRotationMatrix(pivot);
      at.setFromMatrixPosition(pivot);
      unit.setFromMatrixScale(model).multiplyScalar(1+(scale-1)*opened);
      if (opened<1) {
        at.lerp(rest,1-opened);
        rotation.slerp(normal,1-opened);
      }
      model.compose(at,rotation,unit);
    }
    return {frame,carry,widthFor,get lift(){return view?.lift ?? 0;}};
  }

  // Scene units are metres. Pick the seating distance once at the start of a
  // hand. Neither the viewport nor the current look direction enters here.
  function create(scene,camera,seats,eye,edgeZ,farRadius) {
    const single=seats.length===1;
    const k=eye/.875;
    const spot=(x,d,width,y=.004,yaw=0)=>Object.freeze({
      x:x*k,y:y*k,z:edgeZ-d*k,width:width*k,yaw
    });
    // Measure from the midpoint between the two semicircular ends of the
    // felt. This keeps the dealer's area central even on the longer tables.
    const middle=(edgeZ+farRadius)/(2*k);
    const board=Object.freeze(Array.from({length:5},(_,i)=>spot((i-2)*.156,middle+.04,.143)));
    const anchors={
      board,
      hero:spot(0,.215,.143,.005),
      pot:spot(.088,middle-.264,.635,.035),
      pile:spot(-.213,middle-.264,.064,.003),
      bank:spot(-.279,.213,.163,.019),
      deck:spot(-.52,middle+.032,.094,.018,-.095),
      muck:spot(-.501,middle-.233,.095,.005,.19),
      chips:spot(.33,.37,.16,.003)
    };
    const {chips}=HeroProps.create();
    const at=anchors.chips;
    chips.name='Personal chips';
    chips.position.set(at.x,at.y,at.z);
    chips.scale.setScalar(at.width);
    scene.add(chips);
    const v=new THREE.Vector3();
    // Homogeneous projection for DOM controls. Only depth is near-clipped.
    // The overflow of the stage itself crops points beyond the viewport.
    function project(at,W,H) {
      v.set(at.x,at.y,at.z).applyMatrix4(camera.matrixWorldInverse);
      const depth=-v.z;
      if (depth<=camera.near) return {x:-4*W,y:-4*H,width:0,depth};
      v.applyMatrix4(camera.projectionMatrix);
      return {x:(v.x+1)*W/2,y:(1-v.y)*H/2,
        width:at.width*camera.projectionMatrix.elements[0]*W/(2*depth),depth};
    }
    // Map a centered DOM rectangle onto a horizontal sheet of paper by
    // composing its local frame with the exact same projection as Three.
    function layOnFelt(node,at,W,H,model) {
      if (!node || !node.offsetWidth || !node.offsetHeight) return;
      const m=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      const u=at.width/node.offsetWidth;
      const plane=new THREE.Matrix4().makeRotationY(at.yaw)
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI/2))
        .scale(new THREE.Vector3(u,u,u));
      if (model) plane.premultiply(model);
      else plane.setPosition(at.x,at.y,at.z);
      m.multiply(plane);
      const screen=new THREE.Matrix4().set(W*.5,0,0,W*.5, 0,-H*.5,0,H*.5, 0,0,1,0, 0,0,0,1);
      m.premultiply(screen);
      node.style.setProperty('--felt-matrix','matrix3d('+m.elements.join(',')+')');
    }
    function layout(stage,W,H) {
      const p=project(anchors.pot,W,H);
      const pile=project(anchors.pile,W,H);
      const bank=project(anchors.bank,W,H);
      const style=stage.style;
      const set=(name,value)=>style.setProperty(name,value.toFixed(3)+'px');
      set('--pot-x',p.x);set('--pot-y',p.y);set('--pot-size',p.width);
      stage.toggleAttribute('data-small-pot',p.width<112);
      set('--pile-dx',pile.x-p.x);set('--pile-dy',pile.y-p.y);
      set('--bank-x',bank.x);set('--bank-y',bank.y);set('--bank-size',bank.width);
      stage.toggleAttribute('data-bank-away',bank.depth<=camera.near ||
        bank.y>H+50 || bank.x<-bank.width || bank.x>W+bank.width);
      if (single) {
        layOnFelt(stage.querySelector('.gto-board'),{...board[2],width:k*.768},W,H);
        layOnFelt(stage.querySelector('.gto-hero .gto-cards'),{...anchors.hero,width:k*.295},W,H);
        const other=project({x:0,y:.46,z:seats[0].body.position.z,width:.32},W,H);
        set('--owl-y',other.y);set('--owl-size',other.width);
      }
    }
    return {scene,camera,seats,...anchors,hand:heldPair(camera,anchors.hero),project,layout,layOnFelt};
  }
  window.TableSpace=Object.freeze({create});
})();
