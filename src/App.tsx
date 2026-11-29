import {useState} from "react";
import Login from "./pages/Login";
import Hub from "./pages/Hub";
import {CameraProvider, CameraStatusBadge} from "./camera/CameraProvider";

function App() {
    const [userId, setUserId] = useState<string | null>(null);

    return (
        <CameraProvider>
            {userId ? (
                <Hub userId={userId} onLogout={() => setUserId(null)}/>
            ) : (
                <Login onSuccess={setUserId}/>
            )}
            {/* Rendered above the page switch, so the camera indicator is on every screen. */}
            <CameraStatusBadge/>
        </CameraProvider>
    );
}

export default App;
