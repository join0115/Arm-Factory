/**
 * 장면 만들기: 무대(렌더러·캔버스)를 만든 뒤 장면 모형 만들기가 실패하면 무대를 정리하고 오류를 그대로 던짐.
 *   (Scene3D 가 오류를 받아 2D 로 넘어감 — 쓰다 만 렌더러가 메모리에 남지 않게)
 */
export function buildSafely<St, Sc, P>(stage: { scene: Sc; dispose(): void } & St, build: (scene: Sc) => P): P {
  try {
    return build(stage.scene);
  } catch (err) {
    stage.dispose();
    throw err;
  }
}
