package ua.soda.go.stable;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SodaUpdatePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
