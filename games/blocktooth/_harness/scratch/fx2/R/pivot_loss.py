# Reimplements titansim.ts lines 248-283 (non-dash heading + velocity) + 300-305 (position), SIM_HZ 30,
# for a titan at rest whose heading is theta0 away from the escape input, and measures the time lost versus
# walking the escape at full speed from t=0: loss = t - s(t)/maxSp once at full speed.
import math
ACCEL_REACH_S=[0.12,0.16,0.2,0.25,0.3]; DECEL_MUL=1.6; TURN_I=10; TURN_V=5; FACING_MIN=0.7; dt=1/30
def wrap(a):
    while a>math.pi: a-=2*math.pi
    while a<-math.pi: a+=2*math.pi
    return a
def loss(rank, th0):
    turn=TURN_I+(TURN_V-TURN_I)*(rank/4); maxSp=1.0
    h=th0; vx=vz=0.0; x=0.0; t=0.0
    inp=0.0  # escape heading angle 0 -> direction (sin 0, cos 0) = +z
    mx,mz=math.sin(inp),math.cos(inp)
    for i in range(300):
        d=wrap(inp-h); h+=max(-turn*dt,min(turn*dt,d))
        face=math.cos(wrap(inp-h)); f=FACING_MIN+(1-FACING_MIN)*max(0,face)
        tx,tz=mx*maxSp*f,mz*maxSp*f
        accel=maxSp/ACCEL_REACH_S[rank]; cur=math.hypot(vx,vz); tg=math.hypot(tx,tz)
        rate=accel*DECEL_MUL if tg<cur-1e-6 else accel
        dvx,dvz=tx-vx,tz-vz; dv=math.hypot(dvx,dvz); st=rate*dt
        if dv<=st: vx,vz=tx,tz
        else: vx+=dvx/dv*st; vz+=dvz/dv*st
        x+=vz*dt; t+=dt
    return t-x/maxSp
for r in range(5):
    turn=TURN_I+(TURN_V-TURN_I)*(r/4)
    cur=ACCEL_REACH_S[r]/2+(math.pi/2)/turn
    print(f"rank {r}: fairLossS(current)={cur:.3f}s | measured loss th0=0: {loss(r,0):.3f}  90deg: {loss(r,math.pi/2):.3f}  180deg: {loss(r,math.pi-1e-6):.3f}  (old flat 0.150)")

# Moving INTO the tell at full speed (heading toward the rig), input unchanged for REACT_S, then flipped to escape.
# Measure the total time beyond REACT_S to reach e (large) net metres along the escape, as loss vs e/maxSp.
def loss_moving(rank, react=0.35):
    turn=TURN_I+(TURN_V-TURN_I)*(rank/4); maxSp=1.0
    h=math.pi; vx=0.0; vz=-maxSp; x=0.0; t=0.0
    for i in range(400):
        inp = math.pi if t < react - 1e-9 else 0.0
        mx,mz=math.sin(inp),math.cos(inp)
        d=wrap(inp-h); h+=max(-turn*dt,min(turn*dt,d))
        face=math.cos(wrap(inp-h)); f=FACING_MIN+(1-FACING_MIN)*max(0,face)
        tx,tz=mx*maxSp*f,mz*maxSp*f
        accel=maxSp/ACCEL_REACH_S[rank]; cur=math.hypot(vx,vz); tg=math.hypot(tx,tz)
        rate=accel*DECEL_MUL if tg<cur-1e-6 else accel
        dvx,dvz=tx-vx,tz-vz; dv=math.hypot(dvx,dvz); st=rate*dt
        if dv<=st: vx,vz=tx,tz
        else: vx+=dvx/dv*st; vz+=dvz/dv*st
        x+=vz*dt; t+=dt
    return (t-react)-x/maxSp
print()
for r in range(5):
    turn=TURN_I+(TURN_V-TURN_I)*(r/4); cur=ACCEL_REACH_S[r]/2+(math.pi/2)/turn
    decel=1/ACCEL_REACH_S[r]*DECEL_MUL; tb=1/decel; m=0.35+0.5*tb
    print(f"rank {r}: moving-in: charged fairLossS+mo.s+mo.m/v = {cur+tb+m:.3f}s | measured {loss_moving(r):.3f}s")
