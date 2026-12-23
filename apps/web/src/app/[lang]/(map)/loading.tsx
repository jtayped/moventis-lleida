import LoadingMap from "@/components/map/loading-map";

// Keep loading screens inside a route group. One at `app/` or `app/[lang]/`
// makes every page stream a 200 before it runs, so a 404 becomes a soft 404 and
// a redirect a meta refresh.
const LoadingScreen = () => (
  <div className="h-screen w-full">
    <LoadingMap />
  </div>
);

export default LoadingScreen;
