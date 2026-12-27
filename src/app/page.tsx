import { PreviewBoundary } from "@/components/PreviewAccess";
import { YouDoYouStudio } from "@/components/YouDoYouStudio";

export default function HomePage() {
  return (
    <PreviewBoundary>
      <YouDoYouStudio />
    </PreviewBoundary>
  );
}
