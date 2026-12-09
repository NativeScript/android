package android.os;

public class Handler {
    public void handleMessage(Object message) {
    }

    public interface Callback {
        boolean handleMessage(Object message);
    }
}
