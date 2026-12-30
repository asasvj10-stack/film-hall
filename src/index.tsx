import { Composition, registerRoot } from "remotion";
import { Clip, FPS, Long, longPlan, totalFrames, type ClipProps, type LongProps } from "./Clip";

const sample: ClipProps = { ink: "#1d1a16", paper: "#f1e6c8", beats: [] };
const long: LongProps = { ink: "#1d1a16", paper: "#f1e6c8", beats: [], chapters: [] };

const Root = () => (
  <>
    <Composition
      id="Clip"
      component={Clip}
      width={1080}
      height={1920}
      fps={FPS}
      durationInFrames={30}
      defaultProps={sample}
      calculateMetadata={({ props }) => ({ durationInFrames: Math.max(30, totalFrames(props.beats)) })}
    />
    <Composition
      id="Long"
      component={Long}
      width={1920}
      height={1080}
      fps={FPS}
      durationInFrames={30}
      defaultProps={long}
      calculateMetadata={({ props }) => ({ durationInFrames: Math.max(30, longPlan(props.beats, props.chapters).total) })}
    />
  </>
);
registerRoot(Root);
